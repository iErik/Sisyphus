import { sql } from 'drizzle-orm';
import { GraphQLError } from 'graphql';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { accounts, sessions } from '../accounts/accounts-tables.ts';
import {
  ADA,
  captureLog,
  expectNoSecrets,
  SIGN_IN_WAYS,
  useAccountsApp,
  type SignInWay,
} from '../testing/accounts-app.ts';
import { readStream } from '../testing/read-stream.ts';
import { createSampleSchema } from '../testing/sample-schema.ts';
import { createSessionGuard, SILENT_CHECK_MS } from './live-sessions.ts';

const { schema, newsListeners } = createSampleSchema();
const { database, request, post, signIn } = useAccountsApp(schema);
const NOTICE =
  'event: next\ndata: {"errors":[{"message":"Sign in to do this.","extensions":{"code":"NOT_SIGNED_IN"}}]}\n\n' +
  'event: complete\ndata:\n\n';

type Headers = Record<string, string>;

beforeEach(async () => {
  await post('/auth/setup', ADA);
  // Leaves only the sessions that a test starts itself.
  await database.delete(sessions);
  // Only a test moves the time on, so the timer never hides a missing check before an update.
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});

afterEach(async () => {
  await expectNothingLeft();
  vi.useRealTimers();
});

const checkSilentStreams = () => vi.advanceTimersByTime(SILENT_CHECK_MS);

function publish(...news: number[]) {
  for (const send of newsListeners) for (const each of news) send(each);
}

/** Subscribes, and waits until the subscription can get updates. */
async function subscribe(headers: Headers) {
  const count = newsListeners.size;
  const response = await openStream('subscription { news }', headers);
  const stream = readStream(response);
  await vi.waitFor(() => {
    expect(newsListeners.size).toBe(count + 1);
  });
  return stream;
}

function openStream(query: string, headers: Headers = {}, operationName = '') {
  const parameters = new URLSearchParams({ query, ...(operationName && { operationName }) });
  return request(`/graphql?${parameters.toString()}`, {
    headers: { ...headers, accept: 'text/event-stream' },
  });
}

const expectNews = (stream: { text: () => string }, news: number) =>
  vi.waitFor(() => {
    expect(stream.text()).toContain(`{"data":{"news":${news.toString()}}}`);
  });

/** Neither subscriptions nor timers, including Yoga's own, which keeps the connection open. */
const expectNothingLeft = () =>
  vi.waitFor(() => {
    expect(newsListeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

/** Makes every look at the sessions wait until the transaction is over. */
async function lockSessions() {
  const queries = vi.spyOn(database.$client, 'query');
  const transaction = await database.$client.connect();
  await transaction.query('begin; lock table session in access exclusive mode');
  return {
    waitForCheck: () =>
      vi.waitFor(() => {
        expect(queries).toHaveBeenCalled();
      }),
    unlock: async (statement = '') => {
      await transaction.query(`${statement}; commit`);
      transaction.release();
    },
  };
}

const signOut = (headers: Headers) => request('/auth/sign-out', { method: 'POST', headers });
const endings: [string, SignInWay, (headers: Headers) => Promise<unknown>][] = [
  ['signs out of a browser', 'cookie', signOut],
  ['signs out of the desktop app', 'header', signOut],
  ['has their session deleted elsewhere', 'cookie', () => database.delete(sessions)],
  ['lets their session expire', 'cookie', () => database.update(sessions).set({ expiresAt: sql`now()` })],
  ['has their account deleted', 'cookie', () => database.delete(accounts)],
];

describe.each(endings)('when someone %s', (_, way, endSession) => {
  test('ends the subscription instead of sending the next update', async () => {
    const headers = await signIn(way);
    const stream = await subscribe(headers);
    publish(1);
    await expectNews(stream, 1);
    await endSession(headers);
    publish(2);
    await stream.ended;
    expect(stream.text()).not.toContain('"news":2');
    expect(stream.text().endsWith(NOTICE)).toBe(true);
  });

  test('ends a silent subscription at the next check', async () => {
    const headers = await signIn(way);
    const stream = await subscribe(headers);
    await endSession(headers);
    checkSilentStreams();
    await stream.ended;
    expect(stream.text().endsWith(NOTICE)).toBe(true);
  });
});

test("keeps the account's other sessions going, and checks them all with one query", async () => {
  const ended = await signIn('cookie');
  const open = await signIn('header');
  const endedStreams = [await subscribe(ended), await subscribe(ended)];
  const openStreams = [await subscribe(open), await subscribe(open)];
  await signOut(ended);

  const queries = vi.spyOn(database.$client, 'query');
  publish(1);
  await Promise.all(endedStreams.map((stream) => stream.ended));
  await Promise.all(openStreams.map((stream) => expectNews(stream, 1)));
  expect(queries).toHaveBeenCalledOnce();
  for (const stream of endedStreams) expect(stream.text()).not.toContain('"news"');

  queries.mockClear();
  checkSilentStreams();
  await vi.waitFor(() => {
    expect(queries).toHaveBeenCalledOnce();
  });
  await queries.mock.results[0]?.value;
  expect(newsListeners.size).toBe(2);
  publish(2);
  await Promise.all(openStreams.map((stream) => expectNews(stream, 2)));
  for (const stream of openStreams) {
    expect(stream.text()).not.toContain('errors');
    await stream.leave();
  }
});

test('sends none of many waiting updates when the session ends during their check', async () => {
  const headers = await signIn('cookie');
  const streams = [await subscribe(headers), await subscribe(headers)];
  const { waitForCheck, unlock } = await lockSessions();
  publish(1, 2, 3);
  await waitForCheck();
  await unlock('delete from session');
  await Promise.all(streams.map((stream) => stream.ended));
  for (const stream of streams) {
    expect(stream.text()).not.toContain('"news"');
    expect(stream.text().endsWith(NOTICE)).toBe(true);
  }
});

test('cleans up when the client leaves during a check', async () => {
  const stream = await subscribe(await signIn('cookie'));
  const { waitForCheck, unlock } = await lockSessions();
  publish(1);
  await waitForCheck();
  await stream.leave();
  await expectNothingLeft();
  await unlock();
});

test('waits for the cleanup when the client leaves a subscription that is already ending', async () => {
  let finishCleanup = () => {};
  const source = {
    [Symbol.asyncIterator]: () => source,
    next: () => Promise.resolve({ done: false, value: { data: {} } }),
    return: () =>
      new Promise<{ done: true; value: undefined }>((resolve) => {
        finishCleanup = () => {
          resolve({ done: true, value: undefined });
        };
      }),
  };
  const guard = createSessionGuard(database, (error) => new GraphQLError(String(error)));
  const guarded = guard(source, 'a session that has ended');
  expect((await guarded.next()).value).toHaveProperty('errors');

  const hasLeft = vi.fn();
  const leaving = guarded.return?.().then(hasLeft);
  await database.$client.query('select 1');
  expect(hasLeft).not.toHaveBeenCalled();
  finishCleanup();
  await leaving;
  expect(hasLeft).toHaveBeenCalled();
});

describe('renewing the session', () => {
  // The names are there to mislead a check that looks at the text.
  const query = 'query subscription { mine } subscription query { news }';
  const soon = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
  const findEnd = async () => (await database.select().from(sessions))[0]?.expiresAt;

  test.each(SIGN_IN_WAYS)('never happens for a subscription with a %s, or its next one', async (way) => {
    const headers = await signIn(way);
    await database.update(sessions).set({ expiresAt: soon });
    for (const news of [1, 2]) {
      const response = await openStream(query, headers, 'query');
      const stream = readStream(response);
      await vi.waitFor(() => {
        expect(newsListeners.size).toBe(1);
      });
      publish(news);
      await expectNews(stream, news);
      await stream.leave();
      await expectNothingLeft();
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(await findEnd()).toEqual(soon);
    }
  });

  test('still happens for a query in the same request', async () => {
    const headers = await signIn('cookie');
    await database.update(sessions).set({ expiresAt: soon });
    const response = await openStream(query, headers, 'subscription');
    expect(await response.text()).toContain(ADA.email);
    expect(response.headers.getSetCookie()).toHaveLength(1);
    expect((await findEnd())?.getTime()).toBeGreaterThan(soon.getTime());
  });
});

test('leaves subscriptions for anyone alone', async () => {
  const queries = vi.spyOn(database.$client, 'query');
  const stream = readStream(await openStream('subscription { pushes }'));
  await vi.waitFor(() => {
    expect(stream.text()).toContain('"pushes":2');
  });
  checkSilentStreams();
  await stream.leave();
  expect(queries).not.toHaveBeenCalled();
});

test.each([
  ['before an update', () => { publish(1); }],
  ['of a silent subscription', checkSilentStreams],
])('ends the subscription when the check %s fails', async (_, startCheck) => {
  const stream = await subscribe(await signIn('cookie'));
  const readLog = captureLog();
  await database.$client.query('alter table session rename to missing');
  startCheck();
  await stream.ended;
  await database.$client.query('alter table missing rename to session');
  expect(stream.text()).toContain('"INTERNAL_SERVER_ERROR"');
  expect(stream.text()).not.toMatch(/"news"|NOT_SIGNED_IN/);
  expect(readLog()).toContain('relation "session" does not exist');
  expectNoSecrets(readLog());
});
