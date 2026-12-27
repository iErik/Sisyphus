import { ACCOUNT_LIMITS } from '@sisyphus/shared';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { accounts, addressAttempts, failedSignIns, sessions } from '../accounts/accounts-tables.ts';
import { createInvite } from '../invites/invites.ts';
import {
  ADA,
  browserHeaders,
  captureLog,
  countHashes,
  expectNoSecrets,
  PASSWORD,
  refusalOf,
  SIGN_IN_WAYS,
  useAccountsApp,
} from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { resetLinks } from './reset-links-tables.ts';
import { createResetLinkOnServer } from './reset-links.ts';

const { database, request, post, signIn, changeWhileWaiting } = useAccountsApp();
const NEW_PASSWORD = 'let the boulder rest';
/** What the browser of Ada sends. */
let headers: Record<string, string>;
/** The token of a link for Ada. */
let token: string;
let readLog: () => string;

beforeEach(async () => {
  readLog = captureLog();
  headers = browserHeaders(await post('/auth/setup', ADA));
  const { link } = await createResetLinkOnServer(database, AUTH_SETTINGS.publicUrl, ADA.email);
  token = link.split('#')[1] ?? '';
});

afterEach(() => {
  vi.useRealTimers();
});

// Every request comes from an address of its own, unless a test is about the limit.
let addresses = 0;
const elsewhere = () => `198.51.100.${(addresses++ % 250).toString()}`;
const send = (path: string, body: unknown, from = elsewhere()) =>
  post(path, body, undefined, undefined, from);
const check = (body: unknown = { token }, from?: string) => send('/auth/reset-link/check', body, from);
const use = (body: object = {}, from?: string) =>
  send('/auth/reset-link/use', { token, password: NEW_PASSWORD, ...body }, from);
const signInWith = async (password: string, from?: string) =>
  (await send('/auth/sign-in', { ...ADA, password }, from)).status;
const readSession = async (as: Record<string, string>) =>
  (await (await request('/auth/session', { headers: as })).json()) as { account: unknown };

test('sets a new password, and signs the account out everywhere', async () => {
  const signedIn = [headers, ...(await Promise.all(SIGN_IN_WAYS.map((way) => signIn(way))))];
  const checked = await check();
  expect(checked.status).toBe(200);
  expect(await checked.json()).toEqual({ account: { email: ADA.email } });
  for (const as of signedIn) expect((await readSession(as)).account).toMatchObject({ email: ADA.email });

  const before = Date.now();
  const response = await use();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ changed: true });
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await database.$count(sessions)).toBe(0);
  for (const as of signedIn) expect(await readSession(as)).toEqual({ account: null });
  const [stored] = await database.select().from(resetLinks);
  expect(Number(stored?.usedAt)).toBeGreaterThanOrEqual(before);
  expect([await signInWith(PASSWORD), await signInWith(NEW_PASSWORD)]).toEqual([401, 200]);
});

test('changes nothing for anyone else', async () => {
  const [ada] = await database.select().from(accounts);
  const { link } = await createInvite(database, AUTH_SETTINGS.publicUrl, ada, { role: 'member' });
  const grace = { ...ADA, email: 'grace@example.com' };
  const accepted = await send('/auth/invite/accept', { ...grace, token: link.split('#')[1] });
  await send('/auth/sign-in', { ...grace, password: 'wrong' });

  expect((await use()).status).toBe(200);
  expect((await readSession(browserHeaders(accepted))).account).toMatchObject({ email: grace.email });
  expect(await database.select().from(failedSignIns)).toMatchObject([{ count: 1 }]);
  expect((await send('/auth/sign-in', grace)).status).toBe(200);
});

test('lets in someone who was locked out by failed sign-ins', async () => {
  for (let time = 0; time < 10; time++) expect(await signInWith('wrong')).toBe(401);
  expect(await signInWith(PASSWORD)).toBe(429);
  expect((await use()).status).toBe(200);
  expect(await signInWith(NEW_PASSWORD)).toBe(200);
});

test.each([
  ['keeps', ''],
  ['forgets', 'delete from failed_sign_in'],
])('refuses and counts a sign-in that a new password overtakes, which %s failures', async (_, last) => {
  const change = "update credential set password = 'new'; delete from session";
  expect(await changeWhileWaiting(change, () => signInWith(PASSWORD), last)).toBe(401);
  expect(await database.$count(sessions)).toBe(0);
  expect(await database.select().from(failedSignIns)).toMatchObject([{ count: 1 }]);
});

test('ends a session that starts just before the password changes', async () => {
  // Keeps the reset from changing the password until the other session is saved.
  const signingIn = `select from credential for update;
    insert into session (id, token, account_id, expires_at, created_at, updated_at)
    select 'other', 'other', account_id, expires_at, created_at, updated_at from session`;
  expect((await changeWhileWaiting(signingIn, () => use())).status).toBe(200);
  expect(await database.$count(sessions)).toBe(0);
});

test('works once when more people use a link at once than there are connections', async () => {
  const hashes = countHashes();
  const count = 3 * database.$client.options.max;
  const answers = await Promise.all(Array.from({ length: count }, () => use()));
  const refused = answers.filter(({ status }) => status !== 200);
  expect(await Promise.all(refused.map(refusalOf))).toEqual(
    Array.from({ length: count - 1 }, () => [410, 'RESET_LINK_USED']),
  );
  expect(hashes()).toBe(1);
});

test.each([
  ['used', { usedAt: new Date() }, 410, 'RESET_LINK_USED'],
  ['revoked', { revokedAt: new Date() }, 410, 'RESET_LINK_REVOKED'],
  ['expired', { expiresAt: new Date(0) }, 410, 'RESET_LINK_EXPIRED'],
  ['unknown', { tokenHash: 'other' }, 404, 'RESET_LINK_UNKNOWN'],
])('refuses a link that is %s, before hashing the password', async (_, change, status, code) => {
  await database.update(resetLinks).set(change);
  const hashes = countHashes();
  expect(await refusalOf(await check())).toEqual([status, code]);
  expect(await refusalOf(await use())).toEqual([status, code]);
  expect(hashes()).toBe(0);
  expect(await signInWith(PASSWORD)).toBe(200);
});

test('refuses a password that breaks the rules, and accepts the longest one of emoji', async () => {
  const longest = '🪨'.repeat(ACCOUNT_LIMITS.password.max);
  for (const password of ['too short', `${longest}🪨`, undefined]) {
    expect(await refusalOf(await use({ password }))).toEqual([400, 'INVALID_INPUT']);
  }
  const { error } = (await (await send('/auth/reset-link/use', null)).json()) as { error: { message: string } };
  expect(error.message).toMatch(/^The password must have [^.]+\.$/);
  expect((await use({ password: longest })).status).toBe(200);
  expect(await signInWith(longest)).toBe(200);
});

test.each([
  ['credential', 'update'],
  ['session', 'delete'],
  ['failed_sign_in', 'delete'],
  ['reset_link', 'update'],
])('changes nothing and logs no secrets when the %s table fails', async (table, action) => {
  await signInWith('wrong');
  const before = readLog();
  await database.$client.query(`
    create function fail() returns trigger language plpgsql as $$ begin raise 'broken'; end $$;
    create trigger broken before ${action} on ${table} execute function fail()`);
  const response = await use();
  await database.$client.query('drop function fail cascade');

  expect(response.status).toBe(500);
  const written = readLog().slice(before.length) + (await response.text());
  expect(written).toContain('A query failed: broken');
  expectNoSecrets(written);
  expect(written).not.toContain(token);
  expect(written).not.toContain(NEW_PASSWORD);
  expect((await readSession(headers)).account).toMatchObject({ email: ADA.email });
  expect(await database.select().from(failedSignIns)).toMatchObject([{ count: 1 }]);
  expect(await signInWith(PASSWORD)).toBe(200);
  expect((await use()).status).toBe(200);
});

test('refuses the 11th attempt in a minute from one address, across both routes', async () => {
  const start = Date.now();
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  const from = '192.0.2.9';
  for (let time = 0; time < 5; time++) {
    expect((await check(undefined, from)).status).toBe(200);
    expect((await use({ password: 'short' }, from)).status).toBe(400);
  }
  const refused = await check(undefined, from);
  expect(await refusalOf(refused)).toEqual([429, 'TOO_MANY_ATTEMPTS']);
  expect((await use({}, from)).status).toBe(429);
  expect((await check()).status).toBe(200);
  // Signing in has a count of its own.
  expect(await signInWith(PASSWORD, from)).toBe(200);

  vi.setSystemTime(start + 60_000);
  expect((await use({}, from)).status).toBe(200);
  expect(await database.$count(addressAttempts)).toBe(1);
});
