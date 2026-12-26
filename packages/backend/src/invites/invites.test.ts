import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import { ADA, browserHeaders, captureLog, expectNoSecrets, useAccountsApp } from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { invites } from './invites-tables.ts';
import { createInvite, listOpenInvites, revokeInvite } from './invites.ts';

const { database, post, ask } = useAccountsApp();
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const NOW = Date.now();
/** What the browser of the admin sends, who becomes a member in some tests. */
let headers: Record<string, string>;

beforeEach(async () => {
  // Only the clock is fake, so that everything else keeps running.
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  headers = browserHeaders(await post('/auth/setup', ADA));
});

afterEach(() => {
  vi.useRealTimers();
});

interface Answer {
  data?: { createInvite: { invite: { id: string; expiresAt: string }; link: string }; invites: unknown[] };
  errors?: { message: string; extensions: { code: string } }[];
}
const send = async (query: string, as = headers) => (await (await ask(query, as)).json()) as Answer;
const sendCreate = (args: string, as?: Record<string, string>) =>
  send(`mutation { createInvite(${args}) { invite { id role note expiresAt } link } }`, as);
const sendList = (as?: Record<string, string>) => send('{ invites { id role note expiresAt } }', as);
const sendRevoke = (id: string, as?: Record<string, string>) =>
  send(`mutation { revokeInvite(id: "${id}") { id } }`, as);

async function create(args = 'role: MEMBER') {
  const { data } = await sendCreate(args);
  if (!data) throw new Error('The invite was not created');
  return data.createInvite;
}
const codeOf = ({ errors }: Answer) => errors?.[0]?.extensions.code;
const inFuture = (time: number) => new Date(NOW + time).toISOString();

describe('creating an invite', () => {
  test.each(['ADMIN', 'MEMBER'])('with the role %s gives a link, which is not stored', async (role) => {
    const { invite, link } = await create(`role: ${role}, note: " Grace, design "`);
    expect(invite).toMatchObject({ role, note: 'Grace, design', expiresAt: inFuture(7 * DAY) });
    expect(link).toMatch(/^https:\/\/sisyphus\.example\.com\/invite#[\w-]{43}$/);

    const token = link.split('#')[1] ?? '';
    const stored = await database.select().from(invites);
    const [ada] = await database.select().from(accounts);
    const tokenHash = createHash('sha256').update(token).digest('hex');
    expect(stored).toMatchObject([{ id: invite.id, tokenHash, createdBy: ada?.id }]);
    expect(JSON.stringify(stored)).not.toContain(token);
    expect((await sendList()).data?.invites).toEqual([invite]);
  });

  test.each([
    ['a minute ago', -MINUTE, false],
    ['now', 0, false],
    ['in a minute', MINUTE, true],
    ['in 30 days, by a clock that is 5 minutes ahead', 30 * DAY + 5 * MINUTE, true],
    ['in 30 days and 6 minutes', 30 * DAY + 6 * MINUTE, false],
  ])('accepts one that expires %s: %j', async (_, time, accepted) => {
    const answer = await sendCreate(`role: MEMBER, expiresAt: "${inFuture(time)}"`);
    expect(codeOf(answer)).toBe(accepted ? undefined : 'INVALID_INPUT');
    expect(answer.data?.createInvite.invite.expiresAt).toBe(accepted ? inFuture(time) : undefined);
    expect(await database.$count(invites)).toBe(accepted ? 1 : 0);
  });

  test.each(['2027-01-31', '2027-01-31T12:00:00', '2027-02-30T12:00:00Z', 'tomorrow'])(
    'refuses %j as an expiry date',
    async (date) => {
      const { errors } = await sendCreate(`role: MEMBER, expiresAt: "${date}"`);
      expect(errors?.[0]?.message).toContain('A date must have a time and a time zone');
    },
  );

  test.each([
    ['of 100 characters', 'a'.repeat(100), 'a'.repeat(100)],
    ['of 101 characters', 'a'.repeat(101), undefined],
    ['on two lines', 'Grace\\ndesign', undefined],
    ['with only spaces', '  ', null],
  ])('with a note %s', async (_, note, saved) => {
    const answer = await sendCreate(`role: MEMBER, note: "${note}"`);
    expect(codeOf(answer)).toBe(saved === undefined ? 'INVALID_INPUT' : undefined);
    expect(answer.data?.createInvite.invite).toEqual(
      saved === undefined ? undefined : expect.objectContaining({ note: saved }),
    );
  });

  test('keeps the token and its hash out of the log and the answer when saving fails', async () => {
    const readLog = captureLog();
    await database.$client.query('alter table invite add constraint broken check (false)');
    const answer = await sendCreate('role: MEMBER');
    await database.$client.query('alter table invite drop constraint broken');
    expect(codeOf(answer)).toBe('INTERNAL_SERVER_ERROR');
    expect(readLog()).toContain('relation "invite" violates check constraint');
    for (const text of [readLog(), JSON.stringify(answer)]) {
      expectNoSecrets(text);
      expect(text).not.toMatch(/[\w-]{43}/);
    }
  });
});

/** Creates an invite, and makes it stop working in the given way. */
async function createClosed(change: Partial<typeof invites.$inferInsert>) {
  const { invite } = await create();
  await database.update(invites).set(change).where(eq(invites.id, invite.id));
  return invite.id;
}
const closed = [
  ['used', { usedAt: new Date(NOW - 1) }, 'INVITE_USED'],
  ['revoked', { revokedAt: new Date(NOW - 1) }, 'INVITE_REVOKED'],
  ['just expired', { expiresAt: new Date(NOW) }, 'INVITE_EXPIRED'],
] as const;

test('lists only the invites that still work, the newest first', async () => {
  const first = await create();
  vi.setSystemTime(NOW + 1);
  for (const [, change] of closed) await createClosed(change);
  const last = await create('role: ADMIN');
  expect((await sendList()).data?.invites).toEqual([last.invite, first.invite]);
  expect(await database.$count(invites)).toBe(5);
});

describe('revoking an invite', () => {
  test('takes it off the list, and keeps it', async () => {
    const { invite } = await create();
    const other = await create();
    expect(await sendRevoke(invite.id)).toEqual({ data: { revokeInvite: { id: invite.id } } });
    expect((await sendList()).data?.invites).toEqual([other.invite]);
    expect(await database.$count(invites)).toBe(2);
  });

  test('gives the feature code nothing secret', async () => {
    const { invite } = await create();
    const [ada] = await database.select().from(accounts);
    const revoked = await revokeInvite(database, ada, invite.id);
    expect(Object.keys(revoked).sort()).toEqual(['expiresAt', 'id', 'note', 'role']);
  });

  test.each(closed)('refuses one that is %s, and leaves it as it is', async (_, change, code) => {
    const id = await createClosed(change);
    const before = await database.select().from(invites);
    expect(codeOf(await sendRevoke(id))).toBe(code);
    expect(await database.select().from(invites)).toEqual(before);
  });

  test('refuses one that does not exist', async () => {
    expect(codeOf(await sendRevoke('1'))).toBe('INVITE_UNKNOWN');
  });

  test('works once when two admins do it at the same time', async () => {
    const { invite } = await create();
    const other = await database.$client.connect();
    try {
      await other.query('begin; update invite set revoked_at = now()');
      const revoking = sendRevoke(invite.id);
      await vi.waitFor(async () => {
        const { rowCount } = await database.$client.query(
          "select from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
        );
        expect(rowCount).toBe(1);
      });
      await other.query('commit');
      expect(codeOf(await revoking)).toBe('INVITE_REVOKED');
    } finally {
      // Closes the connection, which undoes everything if the test failed halfway.
      other.release(true);
    }
  });
});

test.each([
  ['a member', 'NOT_ALLOWED'],
  ['someone who is signed out', 'NOT_SIGNED_IN'],
])('%s can’t create, list or revoke invites', async (who, code) => {
  const { invite } = await create();
  await database.update(accounts).set({ role: 'member' });
  const as = who === 'a member' ? headers : {};
  const answers = [await sendCreate('role: MEMBER', as), await sendList(as), await sendRevoke(invite.id, as)];
  expect(answers.map(codeOf)).toEqual([code, code, code]);

  // The feature code refuses them too, because REST and MCP will share it.
  const [member] = await database.select().from(accounts);
  const asker = who === 'a member' ? member : undefined;
  const refusal = { code };
  const { publicUrl } = AUTH_SETTINGS;
  await expect(createInvite(database, publicUrl, asker, { role: 'admin' })).rejects.toMatchObject(refusal);
  await expect(listOpenInvites(database, asker)).rejects.toMatchObject(refusal);
  await expect(revokeInvite(database, asker, invite.id)).rejects.toMatchObject(refusal);
  expect(await database.select().from(invites)).toMatchObject([{ id: invite.id, revokedAt: null }]);
});

test('an invite keeps working when the admin who made it loses their account', async () => {
  await create();
  await database.delete(accounts);
  const nextAdmin = browserHeaders(await post('/auth/setup', ADA));
  expect((await sendList(nextAdmin)).data?.invites).toHaveLength(1);
});
