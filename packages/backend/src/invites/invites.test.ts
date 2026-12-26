import crypto, { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { accounts, credentials, sessions } from '../accounts/accounts-tables.ts';
import { DESKTOP_ORIGINS } from '../origins/origins.ts';
import {
  ADA,
  browserHeaders,
  captureLog,
  expectNoSecrets,
  PASSWORD,
  useAccountsApp,
} from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { invites } from './invites-tables.ts';
import { createInvite, listOpenInvites, revokeInvite } from './invites.ts';

const { database, request, post, ask } = useAccountsApp();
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
const tokenOf = ({ link }: { link: string }) => link.split('#')[1] ?? '';
const codeOf = ({ errors }: Answer) => errors?.[0]?.extensions.code;
const inFuture = (time: number) => new Date(NOW + time).toISOString();

describe('creating an invite', () => {
  test.each(['ADMIN', 'MEMBER'])('with the role %s gives a link, which is not stored', async (role) => {
    const { invite, link } = await create(`role: ${role}, note: " Grace, design "`);
    expect(invite).toMatchObject({ role, note: 'Grace, design', expiresAt: inFuture(7 * DAY) });
    expect(link).toMatch(/^https:\/\/sisyphus\.example\.com\/invite#[\w-]{43}$/);

    const token = tokenOf({ link });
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
  const created = await create();
  await database.update(invites).set(change).where(eq(invites.id, created.invite.id));
  return created;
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
    const { invite } = await createClosed(change);
    const before = await database.select().from(invites);
    expect(codeOf(await sendRevoke(invite.id))).toBe(code);
    expect(await database.select().from(invites)).toEqual(before);
  });

  test('refuses one that does not exist', async () => {
    expect(codeOf(await sendRevoke('1'))).toBe('INVITE_UNKNOWN');
  });

  test.each([
    ['another admin revokes it', 'revoked_at = now()', 'INVITE_REVOKED'],
    ['someone accepts it', 'used_at = now()', 'INVITE_USED'],
  ])('is refused when %s at the same time', async (_, change, code) => {
    const { invite } = await create();
    const answer = await changeWhileWaiting(change, () => sendRevoke(invite.id));
    expect(codeOf(answer)).toBe(code);
  });
});

/** Changes every invite at the moment when `work` waits to change one. */
async function changeWhileWaiting<T>(change: string, work: () => Promise<T>): Promise<T> {
  const other = await database.$client.connect();
  try {
    await other.query(`begin; update invite set ${change}`);
    const working = work();
    await vi.waitFor(async () => {
      const { rowCount } = await database.$client.query(
        "select from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      );
      expect(rowCount).toBe(1);
    });
    await other.query('commit');
    return await working;
  } finally {
    // Closes the connection, which undoes everything if the test failed halfway.
    other.release(true);
  }
}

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

const GRACE = { name: 'Grace', email: 'grace@example.com', password: PASSWORD };
const check = (token: unknown) => post('/auth/invite/check', { token });
const accept = (token: unknown, details: object = {}, origin?: string) =>
  post('/auth/invite/accept', { ...GRACE, ...details, token }, origin);
const refusalOf = async (response: Response) => {
  const { error } = (await response.json()) as { error: { code: string } };
  return [response.status, error.code];
};

/** Counts the passwords that get hashed from now on. */
function countHashes(): () => number {
  const spy = vi.spyOn(crypto, 'scrypt');
  // Makes the library, which imported it by name, use the spy too.
  syncBuiltinESMExports();
  return () => spy.mock.calls.length;
}

describe('accepting an invite', () => {
  test.each(['admin', 'member'])('creates an account with the role %s, and signs it in', async (role) => {
    const { invite, link } = await create(`role: ${role.toUpperCase()}`);
    const checked = await check(tokenOf({ link }));
    expect(checked.status).toBe(200);
    expect(await checked.json()).toEqual({ open: true });

    const hashes = countHashes();
    const response = await accept(tokenOf({ link }), { role: 'admin' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(hashes()).toBe(1);
    const account = { id: expect.any(String) as string, name: 'Grace', email: GRACE.email, role };
    const answer = (await response.json()) as { account: { id: string } };
    expect(answer).toEqual({ account });
    const session = await request('/auth/session', { headers: browserHeaders(response) });
    expect(await session.json()).toEqual(answer);
    expect((await post('/auth/sign-in', GRACE)).status).toBe(200);
    expect(await database.select().from(invites)).toMatchObject([
      { id: invite.id, usedBy: answer.account.id, usedAt: new Date(NOW) },
    ]);
  });

  test('gives the desktop app a token and no cookie', async () => {
    const response = await accept(tokenOf(await create()), {}, DESKTOP_ORIGINS[0]);
    expect(response.headers.getSetCookie()).toEqual([]);
    const { token } = (await response.json()) as { token: string };
    const session = await request('/auth/session', { headers: { authorization: `Bearer ${token}` } });
    expect(await session.json()).toMatchObject({ account: { email: GRACE.email } });
  });

  test.each([
    ['a password that is too short', { password: 'short' }, 400, 'INVALID_INPUT'],
    ['an email in use, in capitals', { email: 'ADA@example.com' }, 409, 'EMAIL_IN_USE'],
  ])('with %s creates nothing, and leaves the invite open', async (_, details, status, code) => {
    const token = tokenOf(await create());
    const hashes = countHashes();
    expect(await refusalOf(await accept(token, details))).toEqual([status, code]);
    expect(hashes()).toBe(0);
    expect(await database.$count(accounts)).toBe(1);
    expect((await accept(token)).status).toBe(200);
  });

  test.each(closed)('refuses a link that is %s, before hashing the password', async (_, change, code) => {
    const token = tokenOf(await createClosed(change));
    const hashes = countHashes();
    expect(await refusalOf(await check(token))).toEqual([410, code]);
    expect(await refusalOf(await accept(token))).toEqual([410, code]);
    expect(hashes()).toBe(0);
    expect(await database.$count(accounts)).toBe(1);
  });

  test.each([undefined, null, 1, '', 'unknown', 'a'.repeat(10_000)])('does not know the token %j', async (token) => {
    await create();
    const hashes = countHashes();
    expect(await refusalOf(await check(token))).toEqual([404, 'INVITE_UNKNOWN']);
    expect(await refusalOf(await accept(token))).toEqual([404, 'INVITE_UNKNOWN']);
    expect(hashes()).toBe(0);
  });

  test('refuses a body that is not JSON or far too large, without repeating it', async () => {
    const readLog = captureLog();
    const token = tokenOf(await create());
    const broken = `{"token":"${token}"`;
    const answers = [
      await post('/auth/invite/check', broken),
      await post('/auth/invite/accept', broken),
      await accept(token.repeat(1000)),
    ];
    expect(answers.map(({ status }) => status)).toEqual([404, 400, 413]);
    const texts = await Promise.all(answers.map((answer) => answer.text()));
    expect(texts.join() + readLog()).not.toContain(token);
  });

  test.each(['check', 'accept'])('refuses to %s an invite for another website', async (action) => {
    const token = tokenOf(await create());
    const response = await post(`/auth/invite/${action}`, { ...GRACE, token }, 'https://elsewhere.example');
    expect(response.status).toBe(403);
    expect(await database.$count(accounts)).toBe(1);
  });

  test('works once when more people do it at the same time than there are connections', async () => {
    const token = tokenOf(await create());
    const hashes = countHashes();
    const count = 3 * database.$client.options.max;
    const answers = await Promise.all(
      Array.from({ length: count }, (_, n) => accept(token, { email: `${n.toString()}@example.com` })),
    );
    const refused = answers.filter(({ status }) => status !== 200);
    expect(await Promise.all(refused.map(refusalOf))).toEqual(
      Array.from({ length: count - 1 }, () => [410, 'INVITE_USED']),
    );
    expect(hashes()).toBe(1);
    expect(await database.$count(accounts)).toBe(2);
  });

  test('gives an email one account when two invites are accepted with it at the same time', async () => {
    captureLog();
    const tokens = [tokenOf(await create()), tokenOf(await create())];
    const answers = await Promise.all(tokens.map((token) => accept(token)));
    const refused = answers.findIndex(({ status }) => status !== 200);
    expect(answers[1 - refused]?.status).toBe(200);
    expect(answers[refused] && (await refusalOf(answers[refused]))).toEqual([409, 'EMAIL_IN_USE']);
    expect(await database.$count(accounts)).toBe(2);
    expect((await accept(tokens[refused], { email: 'other@example.com' })).status).toBe(200);
  });

  test.each([
    ['revoked', 'revoked_at = now()', 'INVITE_REVOKED'],
    ['expired', "expires_at = '2020-01-01'", 'INVITE_EXPIRED'],
  ])('refuses an invite that is %s while it waits', async (_, change, code) => {
    const token = tokenOf(await create());
    const response = await changeWhileWaiting(change, () => accept(token));
    expect(await refusalOf(response)).toEqual([410, code]);
    expect(await database.$count(accounts)).toBe(1);
  });

  test.each(['account', 'credential', 'session', 'invite'])(
    'keeps nothing and logs no secrets when saving to the %s table fails',
    async (table) => {
      const token = tokenOf(await create());
      const readLog = captureLog();
      const rows = async () =>
        Promise.all([accounts, credentials, sessions].map((each) => database.$count(each)));
      const before = await rows();
      await database.$client.query(`alter table ${table} add constraint broken check (false) not valid`);
      const response = await accept(token);
      await database.$client.query(`alter table ${table} drop constraint broken`);

      expect(response.headers.getSetCookie()).toEqual([]);
      const answer = await response.text();
      expect(JSON.parse(answer)).toMatchObject({ error: { code: 'INTERNAL_SERVER_ERROR' } });
      expect(readLog()).toContain(`relation "${table}" violates check constraint`);
      expectNoSecrets(readLog() + answer);
      expect(readLog() + answer).not.toContain(token);
      expect(readLog()).not.toContain(GRACE.email);
      expect(await rows()).toEqual(before);
      expect((await accept(token)).status).toBe(200);
    },
  );
});
