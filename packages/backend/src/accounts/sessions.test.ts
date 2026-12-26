import { beforeEach, describe, expect, test } from 'vitest';
import { openDatabase } from '../database/database.ts';
import { DESKTOP_ORIGINS } from '../origins/origins.ts';
import {
  ADA,
  captureLog,
  expectNoSecrets,
  PASSWORD,
  useAccountsApp,
} from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { startInterruptibleProxy } from '../testing/interruptible-proxy.ts';
import { sessions } from './accounts-tables.ts';
import { createAuth } from './auth.ts';
import { findOpenSessions } from './sessions.ts';

const { url, database, request, post } = useAccountsApp();
const DAY = 24 * 60 * 60 * 1000;
const COOKIE = '__Secure-sisyphus.session_token';
const [DESKTOP = ''] = DESKTOP_ORIGINS;
const signedOut = { account: null };
const signedIn = { account: { name: 'Ada', email: ADA.email, role: 'admin' } };

beforeEach(async () => {
  await post('/auth/setup', ADA);
  // Leaves only the sessions that a test starts itself.
  await database.delete(sessions);
});

const signIn = (details: unknown = ADA, origin?: string) => post('/auth/sign-in', details, origin);

/** The two ways to send a token. */
const asCookie = (token: string) => ({ cookie: `${COOKIE}=${encodeURIComponent(token)}` });
const asHeader = (token: string) => ({ authorization: `Bearer ${token}` });
const ways = [
  ['cookie', asCookie],
  ['header', asHeader],
] as const;

async function getToken() {
  return ((await (await signIn(ADA, DESKTOP)).json()) as { token: string }).token;
}

const whoAmI = (headers: Record<string, string>) => request('/auth/session', { headers });

function signOut(headers: Record<string, string>) {
  const origin = 'cookie' in headers ? AUTH_SETTINGS.publicUrl : DESKTOP;
  return request('/auth/sign-out', { method: 'POST', headers: { origin, ...headers } });
}

/** Moves the end of every session, counted in days from now. */
const endIn = (days: number) =>
  database.update(sessions).set({ expiresAt: new Date(Date.now() + days * DAY) });

async function daysLeft() {
  const [session] = await database.select().from(sessions);
  return session && (session.expiresAt.getTime() - Date.now()) / DAY;
}

describe('signing in', () => {
  test('gives a browser a cookie and keeps the token out of the body', async () => {
    const response = await signIn({ ...ADA, email: 'ADA@example.com' });
    expect(response.status).toBe(200);
    const body = (await response.json()) as object;
    expect(body).toMatchObject(signedIn);
    expect(body).not.toHaveProperty('token');
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^__Secure-sisyphus\.session_token=[^;]+; Max-Age=2592000; Path=\/; HttpOnly; Secure; SameSite=Lax$/),
    ]);
    expect(response.headers.get('set-auth-token')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await daysLeft()).toBeCloseTo(30, 1);
  });

  test.each(DESKTOP_ORIGINS)('gives the desktop app at %s a token and no cookie', async (origin) => {
    const response = await signIn(ADA, origin);
    expect(await response.json()).toMatchObject({ ...signedIn, token: expect.any(String) as string });
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(response.headers.get('set-auth-token')).toBeNull();
  });

  test('answers a wrong email and a wrong password in exactly the same way', async () => {
    const answers = await Promise.all(
      [
        { ...ADA, email: 'grace@example.com' },
        { ...ADA, password: 'let the boulder go' },
        { ...ADA, password: '' },
      ].map(async (details) => {
        const response = await signIn(details);
        return [response.status, [...response.headers], await response.text()];
      }),
    );
    expect(answers[0]?.[0]).toBe(401);
    expect(answers[0]?.[2]).toBe(
      '{"error":{"code":"WRONG_CREDENTIALS","message":"Wrong email or password."}}',
    );
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    expect(await database.$count(sessions)).toBe(0);
  });

  test.each([
    ['something other than JSON', 'email=ada', /^The email must.*The password must/],
    ['wrong types', { email: {}, password: [PASSWORD] }, /^The email must.*The password must/],
    ['no password', { email: ADA.email }, /^The password must/],
    ['a very long password', { ...ADA, password: 'a'.repeat(129) }, /^The password must/],
    ['something other than an email', { ...ADA, email: 'ada' }, /^The email must/],
  ])('refuses %s, and says why', async (_, body, message) => {
    const response = await signIn(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: 'INVALID_INPUT', message: expect.stringMatching(message) as string },
    });
  });
});

describe.each(ways)('with the token in the %s', (way, send) => {
  test('says who is signed in, until they sign out', async () => {
    const token = await getToken();
    const other = await getToken();
    const response = await whoAmI(send(token));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject(signedIn);
    // Nothing to renew yet.
    expect(response.headers.getSetCookie()).toEqual([]);

    const goodbye = await signOut(send(token));
    expect(goodbye.status).toBe(200);
    expect(await goodbye.json()).toEqual(signedOut);
    const cookies = goodbye.headers.getSetCookie();
    if (way === 'header') expect(cookies).toEqual([]);
    else expect(cookies).toContainEqual(expect.stringContaining(`${COOKIE}=; Max-Age=0`));

    for (const [, sendAgain] of ways) {
      expect(await (await whoAmI(sendAgain(token))).json()).toEqual(signedOut);
    }
    // Only that session ended.
    expect(await (await whoAmI(send(other))).json()).toMatchObject(signedIn);
  });

  test('refuses a token copied from the database, or with another signature', async () => {
    const token = await getToken();
    const [raw = '', signature = ''] = token.split('.');
    const [stored] = await database.select().from(sessions);
    expect(raw).toBe(stored?.token);
    const changed = (signature.startsWith('A') ? 'B' : 'A') + signature.slice(1);
    const forged = [raw, `${raw}.`, `${raw}.${raw}`, `${raw}.${changed}`, `x${token}`, `.${signature}`, ''];
    for (const value of forged) {
      expect(await (await whoAmI(send(value))).json(), value).toEqual(signedOut);
      await signOut(send(value));
    }
    expect(await (await whoAmI(send(token))).json()).toMatchObject(signedIn);
  });

  test('refuses an expired session', async () => {
    const token = await getToken();
    await endIn(-0.001);
    const response = await whoAmI(send(token));
    expect(await response.json()).toEqual(signedOut);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  test('renews a session once a day, for another 30 days', async () => {
    const token = await getToken();
    await endIn(29.1);
    expect((await whoAmI(send(token))).headers.getSetCookie()).toEqual([]);
    expect(await daysLeft()).toBeCloseTo(29.1, 1);

    await endIn(28.9);
    const { headers } = await whoAmI(send(token));
    expect(await daysLeft()).toBeCloseTo(30, 1);
    const cookies = headers.getSetCookie();
    if (way === 'header') {
      expect(cookies).toEqual([]);
    } else {
      expect(cookies[0]).toMatch(/^__Secure-sisyphus\.session_token=.*; Max-Age=2592000;.*; HttpOnly; Secure/);
      expect(cookies[0]).toContain(encodeURIComponent(token));
    }
    expect(headers.get('set-auth-token')).toBeNull();
    expect((await whoAmI(send(token))).headers.getSetCookie()).toEqual([]);
  });
});

test("doesn't give the desktop app a cookie when its session is renewed", async () => {
  const token = await getToken();
  await endIn(10);
  const { headers } = await whoAmI({ origin: DESKTOP, ...asHeader(token) });
  expect(await daysLeft()).toBeCloseTo(30, 1);
  expect(headers.getSetCookie()).toEqual([]);
});

test('works in a browser that also sends the password of a proxy', async () => {
  const headers = { ...asCookie(await getToken()), authorization: 'Basic YWRhOmJvdWxkZXI=' };
  await endIn(10);
  const response = await whoAmI(headers);
  expect(await response.json()).toMatchObject(signedIn);
  expect(response.headers.getSetCookie()).toHaveLength(1);
  await signOut(headers);
  expect(await (await whoAmI(headers)).json()).toEqual(signedOut);
});

test('says that nobody is signed in when there is no token, also after signing out', async () => {
  expect(await (await whoAmI({})).json()).toEqual(signedOut);
  const response = await signOut({});
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(signedOut);
});

/** Makes PostgreSQL skip a change to a session without an error. */
async function skipping(change: 'update' | 'delete', work: () => Promise<Response>) {
  await database.$client.query(`
    create or replace function skip() returns trigger language plpgsql as 'begin return null; end';
    create trigger skip before ${change} on session for each row execute function skip();
  `);
  try {
    return await work();
  } finally {
    await database.$client.query('drop trigger skip on session');
  }
}

test('reports a failure when signing out did not end the session', async () => {
  const token = await getToken();
  const readLog = captureLog();
  const response = await skipping('delete', () => signOut(asCookie(token)));
  expect(response.status).toBe(500);
  // The browser keeps its cookie, so the person can try again.
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(readLog()).toContain('did not end the session');
  expectNoSecrets(readLog());
  expect(await (await whoAmI(asCookie(token))).json()).toMatchObject(signedIn);
});

test('says that nobody is signed in when the session ends while it is renewed', async () => {
  const token = await getToken();
  await endIn(10);
  const response = await skipping('update', () => whoAmI(asCookie(token)));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(signedOut);
});

test.each([
  ['signing in', 'credential', () => signIn()],
  ['signing in', 'session', () => signIn()],
  ['asking who is signed in', 'session', (token: string) => whoAmI(asCookie(token))],
  ['asking who is signed in', 'account', (token: string) => whoAmI(asHeader(token))],
  ['signing out', 'session', (token: string) => signOut(asCookie(token))],
])('keeps secrets out of the log when %s fails at the %s table', async (_, table, work) => {
  const token = await getToken();
  const readLog = captureLog();
  await database.$client.query(`alter table ${table} rename to missing`);
  const response = await work(token);
  await database.$client.query(`alter table missing rename to ${table}`);

  expect(response.status).toBe(500);
  expect(response.headers.getSetCookie()).toEqual([]);
  const answer = await response.text();
  expect(JSON.parse(answer)).toMatchObject({ error: { code: 'INTERNAL_SERVER_ERROR' } });
  expect(readLog()).toContain('does not exist');
  expectNoSecrets(readLog());
  expectNoSecrets(answer);
});

test("doesn't open any route of the library", async () => {
  const paths = Object.values(createAuth(database, AUTH_SETTINGS).api).map(({ path }) => path);
  expect(paths).toEqual(expect.arrayContaining(['/sign-up/email', '/sign-in/email', '/get-session']));
  for (const path of paths) {
    for (const prefix of ['', '/auth', '/api/auth']) {
      expect((await request(prefix + path)).status, `GET ${prefix}${path}`).toBe(404);
      // The one path where ours has the same name.
      if (prefix + path === '/auth/sign-out') continue;
      expect((await post(prefix + path, ADA)).status, `POST ${prefix}${path}`).toBe(404);
    }
  }
});

test('gives up on a database that hangs, and closes the connection', async () => {
  const proxy = await startInterruptibleProxy(url);
  const hanging = openDatabase(proxy.url);
  expect(await findOpenSessions(hanging, ['unknown'])).toEqual(new Set());
  expect(hanging.$client.totalCount).toBe(1);
  proxy.setMode('hanging');
  await expect(findOpenSessions(hanging, ['unknown'])).rejects.toThrow('timeout');
  expect(hanging.$client.totalCount).toBe(0);
  await hanging.$client.end();
  proxy.close();
});
