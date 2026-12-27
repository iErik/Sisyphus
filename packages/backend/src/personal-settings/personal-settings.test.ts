import { setTimeout as sleep } from 'node:timers/promises';
import { ACCOUNT_LIMITS } from '@sisyphus/shared';
import { hashPassword } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test } from 'vitest';
import { accounts, failedSignIns, sessions } from '../accounts/accounts-tables.ts';
import { createInvite } from '../invites/invites.ts';
import { resetLinks } from '../reset-links/reset-links-tables.ts';
import { createResetLinkOnServer } from '../reset-links/reset-links.ts';
import {
  ADA,
  browserHeaders,
  captureLog,
  expectNoSecrets,
  PASSWORD,
  refusalOf,
  SIGN_IN_WAYS,
  useAccountsApp,
} from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';

const { database, request, post, ask, signIn, changeWhileWaiting } = useAccountsApp();
const ADA_ACCOUNT = { name: ADA.name, email: ADA.email, role: 'ADMIN' };
const GRACE = { ...ADA, name: 'Grace', email: 'grace@example.com' };
const NEW_PASSWORD = 'let the boulder rest';
/** What the browsers of the two send. Ada is an admin, and Grace a member. */
let ada: Record<string, string>;
let grace: Record<string, string>;
let readLog: () => string;

beforeEach(async () => {
  readLog = captureLog();
  ada = browserHeaders(await post('/auth/setup', ADA));
  const [admin] = await database.select().from(accounts);
  const { link } = await createInvite(database, AUTH_SETTINGS.publicUrl, admin, { role: 'member' });
  grace = browserHeaders(await post('/auth/invite/accept', { ...GRACE, token: link.split('#')[1] }));
});

/** Runs one of the changes, and gives the changed account, or the error's code and message. */
async function run(field: string, args: Record<string, string>, as = ada) {
  const names = Object.keys(args);
  const types = names.map((name) => `$${name}: String!`).join();
  const values = names.map((name) => `${name}: $${name}`).join();
  const query = `mutation (${types}) { ${field}(${values}) { name email role } }`;
  const { data, errors } = (await (await ask(query, as, args)).json()) as {
    data?: Record<string, unknown> | null;
    errors?: { message: string; extensions: { code: string } }[];
  };
  const [error] = errors ?? [];
  return { result: error?.extensions.code ?? data?.[field], message: error?.message };
}
const changeName = async (name: string, as?: typeof ada) =>
  (await run('changeMyName', { name }, as)).result;
const changeEmail = async (email: string, currentPassword = PASSWORD, as?: typeof ada) =>
  (await run('changeMyEmail', { email, currentPassword }, as)).result;
const changePassword = async (newPassword = NEW_PASSWORD, currentPassword = PASSWORD, as?: typeof ada) =>
  (await run('changeMyPassword', { newPassword, currentPassword }, as)).result;

// Every sign-in comes from an address of its own, so that only the limit of the account applies.
let addresses = 0;
const signInWith = async (details: Partial<typeof ADA> = {}) => {
  const from = `198.51.100.${(addresses++ % 250).toString()}`;
  const body = { ...ADA, ...details };
  return (await post('/auth/sign-in', body, undefined, undefined, from)).status;
};
const isSignedIn = async (headers: Record<string, string>) => {
  const answer = await request('/auth/session', { headers });
  return ((await answer.json()) as { account: unknown }).account !== null;
};
const areSignedIn = (...everyone: Record<string, string>[]) => Promise.all(everyone.map(isSignedIn));
const createLink = (email = ADA.email) =>
  createResetLinkOnServer(database, AUTH_SETTINGS.publicUrl, email);
const countFailures = async () => (await database.select().from(failedSignIns))[0]?.count ?? 0;

test('changes only the name of whoever asks', async () => {
  expect(await changeName(' Countess ')).toEqual({ ...ADA_ACCOUNT, name: 'Countess' });
  expect(await changeName('Admiral', grace)).toMatchObject({ name: 'Admiral', email: GRACE.email });
  expect(await database.select().from(accounts).orderBy(accounts.email)).toMatchObject([
    { name: 'Countess', email: ADA.email },
    { name: 'Admiral', email: GRACE.email },
  ]);
});

test('changes the email, which signs in at once, and keeps every session', async () => {
  const other = await signIn('header');
  const email = 'ada@new.example.com';
  expect(await changeEmail('Ada@New.example.com')).toEqual({ ...ADA_ACCOUNT, email });
  expect([await signInWith(), await signInWith({ email })]).toEqual([401, 200]);
  expect(await areSignedIn(ada, other, grace)).toEqual([true, true, true]);
  expect(await signInWith(GRACE)).toBe(200);
});

test('refuses an email in use whatever its capitals, but not your own', async () => {
  expect(await changeEmail('GRACE@example.com')).toBe('EMAIL_IN_USE');
  // Someone with a wrong password can't find out which emails have accounts.
  expect(await changeEmail('GRACE@example.com', 'wrong')).toBe('WRONG_PASSWORD');
  expect(await changeEmail('ADA@example.com')).toEqual(ADA_ACCOUNT);
});

test.each(SIGN_IN_WAYS)('changes the password, and keeps only the session that asks: %s', async (way) => {
  const asking = await signIn(way);
  const others = [ada, ...(await Promise.all(SIGN_IN_WAYS.map((other) => signIn(other))))];
  expect(await changePassword(undefined, undefined, asking)).toEqual(ADA_ACCOUNT);
  expect(await areSignedIn(...others)).toEqual([false, false, false]);
  expect(await areSignedIn(asking, grace)).toEqual([true, true]);
  expect([await signInWith(), await signInWith({ password: NEW_PASSWORD })]).toEqual([401, 200]);
  expect(await signInWith(GRACE)).toBe(200);
});

const LONGEST = '🪨'.repeat(ACCOUNT_LIMITS.password.max);
const PASSWORD_RULE = 'The password must have 12 to 128 characters.';
test.each([
  ['changeMyName', { name: '' }, 'The name must have 1 to 100 characters, on one line.'],
  ['changeMyEmail', { email: 'ada', currentPassword: PASSWORD }, 'The email must be a valid address.'],
  ['changeMyPassword', { newPassword: 'too short', currentPassword: PASSWORD }, PASSWORD_RULE],
  ['changeMyPassword', { newPassword: `${LONGEST}🪨`, currentPassword: PASSWORD }, PASSWORD_RULE],
  [
    'changeMyPassword',
    { newPassword: NEW_PASSWORD, currentPassword: `${LONGEST}🪨` },
    'The current password must be a text of up to 128 characters.',
  ],
])('explains only the rule that is broken: %s', async (field, args, message) => {
  expect(await run(field, args)).toEqual({ result: 'INVALID_INPUT', message });
  expect(await countFailures()).toBe(0);
});

test('accepts the longest password of emoji', async () => {
  expect(await changePassword(LONGEST)).toEqual(ADA_ACCOUNT);
  expect(await signInWith({ password: LONGEST })).toBe(200);
});

test('refuses someone who is not signed in', async () => {
  const visitor = { origin: AUTH_SETTINGS.publicUrl };
  expect(await changeName('Eve', visitor)).toBe('NOT_SIGNED_IN');
  expect(await changeEmail('eve@example.com', PASSWORD, visitor)).toBe('NOT_SIGNED_IN');
  expect(await changePassword(undefined, undefined, visitor)).toBe('NOT_SIGNED_IN');
});

test.each([
  ['email', () => changeEmail('new@example.com')],
  ['password', () => changePassword()],
])('cancels only your own reset link when you change the %s', async (_, change) => {
  await createLink();
  const { resetLink } = await createLink(GRACE.email);
  expect(await change()).toMatchObject({ name: ADA.name });
  const links = await database.select().from(resetLinks);
  expect(links.filter(({ revokedAt }) => !revokedAt).map(({ id }) => id)).toEqual([resetLink.id]);
});

test('shares one limit for wrong passwords with sign-in, and leaves sessions open', async () => {
  for (let time = 0; time < 5; time++) {
    expect(await signInWith({ password: 'wrong' })).toBe(401);
    expect(await changePassword(undefined, 'wrong')).toBe('WRONG_PASSWORD');
  }
  expect(await signInWith()).toBe(429);
  expect(await changePassword()).toBe('TOO_MANY_ATTEMPTS');
  expect(await changeEmail('new@example.com')).toBe('TOO_MANY_ATTEMPTS');
  expect(await changeName('Countess')).toMatchObject({ name: 'Countess' });
  expect(await changeEmail('new@example.com', PASSWORD, grace)).toMatchObject({ name: 'Grace' });
});

test('counts only wrong passwords, and keeps the count when a change succeeds', async () => {
  expect(await changePassword(undefined, 'wrong')).toBe('WRONG_PASSWORD');
  expect(await changeEmail(GRACE.email)).toBe('EMAIL_IN_USE');
  expect(await changePassword()).toEqual(ADA_ACCOUNT);
  expect(await countFailures()).toBe(1);
});

describe('at the same moment', () => {
  const newHash = "update credential set password = 'new'";

  test('refuses an email that someone else is about to get', async () => {
    const other = "update account set email = 'both@example.com' where role = 'member'";
    const answer = await changeWhileWaiting(other, () => changeEmail('both@example.com'));
    expect(answer).toBe('EMAIL_IN_USE');
    expect(await countFailures()).toBe(0);
  });

  test('refuses the email of someone who is changing it, without waiting for them', async () => {
    await database.transaction(async (transaction) => {
      const change = { email: 'new@example.com' };
      await transaction.update(accounts).set(change).where(eq(accounts.email, GRACE.email));
      expect(await changeEmail(GRACE.email)).toBe('EMAIL_IN_USE');
    });
  });

  test('lets one of more password changes than there are connections succeed', async () => {
    const passwords = Array.from(
      { length: 3 * database.$client.options.max },
      (_, index) => `${NEW_PASSWORD} ${index.toString()}`,
    );
    const answers = await Promise.all(passwords.map((password) => changePassword(password)));
    const winner = answers.findIndex((answer) => typeof answer === 'object');
    const others = new Set(answers.filter((_, index) => index !== winner));
    expect(others).toEqual(new Set(['WRONG_PASSWORD', 'TOO_MANY_ATTEMPTS']));
    expect(await areSignedIn(ada, grace)).toEqual([true, true]);
    await database.delete(failedSignIns);
    expect(await signInWith({ password: passwords[winner] ?? '' })).toBe(200);
  });

  test.each([
    ['in the same session', newHash, 'WRONG_PASSWORD', 1],
    ['in another session', `${newHash}; delete from session`, 'NOT_SIGNED_IN', 0],
  ])('refuses a change that another one overtakes: %s', async (_, other, code, failures) => {
    expect(await changeWhileWaiting(other, () => changePassword())).toBe(code);
    expect(await countFailures()).toBe(failures);
  });

  test.each([
    ['password', () => changePassword()],
    ['email', () => changeEmail('new@example.com')],
  ])('counts no failure when a reset ends the session just before a change of the %s', async (_, change) => {
    const reset = `update credential set password = '${await hashPassword(NEW_PASSWORD)}'; delete from session`;
    // The request has checked its session by then, and waits to read the password.
    const lock = 'lock table credential';
    expect(await changeWhileWaiting(lock, change, reset)).toBe('NOT_SIGNED_IN');
    expect(await countFailures()).toBe(0);
  });

  test('refuses a change that a reset overtakes', async () => {
    await createLink();
    // A reset locks the link first. The change must not hold up what comes after that.
    const reset = `${newHash}; delete from session; update reset_link set used_at = now()`;
    const lock = 'select from reset_link for update';
    expect(await changeWhileWaiting(lock, () => changePassword(), reset)).toBe('NOT_SIGNED_IN');
    expect(await database.select().from(resetLinks)).toMatchObject([{ revokedAt: null }]);
  });

  test('refuses a reset that a change overtakes', async () => {
    const { link } = await createLink();
    const use = () =>
      post('/auth/reset-link/use', { token: link.split('#')[1], password: 'a password from a reset' });
    const cancel = 'update reset_link set revoked_at = now()';
    const answer = await changeWhileWaiting(cancel, use, newHash);
    expect(await refusalOf(answer)).toEqual([410, 'RESET_LINK_REVOKED']);
  });

  test('ends a session that starts just before the password changes', async () => {
    // Keeps the change from saving the password until the other session is saved.
    const signingIn = `select from credential for update;
      insert into session (id, token, account_id, expires_at, created_at, updated_at)
      select 'other', 'other', id, now() + interval '1 day', now(), now() from account
      where role = 'admin'`;
    expect(await changeWhileWaiting(signingIn, () => changePassword())).toEqual(ADA_ACCOUNT);
    expect(await database.$count(sessions)).toBe(2);
  });

  test('leaves no session of people who keep signing in with the old password', async () => {
    // Fewer than the 10 that the limit lets through at once, because each one counts until it succeeds.
    const signingIn = Array.from({ length: 6 }, async (_, index) => {
      await sleep(index * 10);
      let times = 0;
      while ((await signInWith()) === 200) times++;
      return times;
    });
    await sleep(100);
    expect(await changePassword()).toEqual(ADA_ACCOUNT);
    expect(Math.max(...(await Promise.all(signingIn)))).toBeGreaterThan(0);
    expect(await countFailures()).toBe(6);
    expect(await database.$count(sessions)).toBe(2);
    expect(await areSignedIn(ada, grace)).toEqual([true, true]);
  });
});

test.each([
  ['password', 'reset_link', 'update'],
  ['password', 'credential', 'update'],
  ['password', 'session', 'delete'],
  ['email', 'reset_link', 'update'],
  ['email', 'account', 'update'],
])('changes no %s and logs no secrets when the %s table fails', async (what, table, action) => {
  const other = await signIn('header');
  await createLink();
  const before = readLog();
  await database.$client.query(`
    create function fail() returns trigger language plpgsql as $$ begin raise 'broken'; end $$;
    create trigger broken before ${action} on ${table} for each row execute function fail()`);
  const email = 'new@example.com';
  const answer = await (what === 'email' ? changeEmail(email) : changePassword());
  await database.$client.query('drop function fail cascade');

  expect(answer).toBe('INTERNAL_SERVER_ERROR');
  const written = readLog().slice(before.length);
  expect(written).toContain('A query failed: broken');
  expectNoSecrets(written);
  for (const secret of [NEW_PASSWORD, email]) expect(written).not.toContain(secret);
  expect(await isSignedIn(other)).toBe(true);
  expect(await database.select().from(resetLinks)).toMatchObject([{ revokedAt: null }]);
  expect(await countFailures()).toBe(0);
  expect(await signInWith()).toBe(200);
});
