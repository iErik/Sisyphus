import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  ADA,
  captureLog,
  expectNoSecrets,
  PASSWORD,
  useAccountsApp,
} from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { addressAttempts, failedSignIns, sessions } from './accounts-tables.ts';
import { reserveFailure } from './sign-in-limits.ts';

const { database, request, post } = useAccountsApp();
const MINUTE = 60 * 1000;
const START = Date.now();
const WRONG = 'let the boulder go';

beforeEach(async () => {
  // Only the clock is fake, so that everything else keeps running.
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  await post('/auth/setup', ADA);
});

afterEach(() => {
  vi.useRealTimers();
});

const waitUntil = (minutes: number) => vi.setSystemTime(START + minutes * MINUTE);

interface Attempt {
  email?: string;
  password?: string;
  /** Where the connection comes from. */
  from?: string;
  headers?: Record<string, string>;
  trustedProxies?: string[];
}

function signIn({ email = ADA.email, password = PASSWORD, from, headers, trustedProxies = [] }: Attempt) {
  const init = {
    method: 'POST',
    headers: { origin: AUTH_SETTINGS.publicUrl, ...headers },
    body: JSON.stringify({ email, password }),
  };
  return request('/auth/sign-in', init, { ...AUTH_SETTINGS, trustedProxies }, from);
}

/** Tries several times at once, and gives the status of each answer in order of size. */
async function tryAtOnce(times: number, attempt: (index: number) => Attempt) {
  const answers = await Promise.all(Array.from({ length: times }, (_, index) => signIn(attempt(index))));
  return answers.map(({ status }) => status).sort();
}

const repeat = (status: number, times: number) => Array.from({ length: times }, () => status);

/** Every attempt from an address of its own, so that only the limit of the account applies. */
let addresses = 0;
const elsewhere = () => `198.51.100.${(addresses++ % 250).toString()}`;
const fail = (times: number, email?: string) =>
  tryAtOnce(times, () => ({ email, password: WRONG, from: elsewhere() }));

test('lets an address try 5 times in a minute, also at once, and counts the times it worked', async () => {
  const attempt = (index: number) => ({ email: `${index.toString()}@example.com`, password: WRONG });
  expect((await signIn({})).status).toBe(200);
  expect(await tryAtOnce(15, attempt)).toEqual([...repeat(401, 4), ...repeat(429, 11)]);
  expect((await signIn({})).status).toBe(429);
  expect((await signIn({ from: '192.0.2.2' })).status).toBe(200);

  waitUntil(0.99);
  expect((await signIn({})).status).toBe(429);
  waitUntil(1);
  expect(await tryAtOnce(6, () => ({}))).toEqual([...repeat(200, 5), 429]);
});

test.each([
  ['with an account', ADA.email],
  ['without an account', 'grace@example.com'],
])('allows 10 failures in 15 minutes for an email %s, also at once', async (_, email) => {
  expect(await fail(1, email)).toEqual([401]);
  waitUntil(10);
  expect(await fail(30, email.toUpperCase())).toEqual([...repeat(401, 9), ...repeat(429, 21)]);
  waitUntil(14.99);
  expect(await fail(1, email)).toEqual([429]);
  // Counts from the first failure, and refused attempts don't make it longer.
  waitUntil(15);
  expect(await fail(11, email)).toEqual([...repeat(401, 10), 429]);
});

test('refuses the right password while an account is limited, and leaves other accounts alone', async () => {
  await fail(10);
  expect((await signIn({ from: elsewhere() })).status).toBe(429);
  expect(await fail(1, 'grace@example.com')).toEqual([401]);
  waitUntil(15);
  expect((await signIn({ from: elsewhere() })).status).toBe(200);
});

test("doesn't count a sign-in that works, and keeps the failures before it", async () => {
  // If this one started the 15 minutes, they would be over too early below.
  await signIn({ from: elsewhere() });
  waitUntil(10);
  await fail(9);
  for (let time = 0; time < 3; time++) expect((await signIn({ from: elsewhere() })).status).toBe(200);
  waitUntil(16);
  expect(await fail(2)).toEqual([401, 429]);
});

test("doesn't take a failure back from a count that has started again since", async () => {
  const takeBack = await reserveFailure(database, AUTH_SETTINGS.authSecret, ADA.email);
  waitUntil(15);
  await fail(1);
  await takeBack();
  expect(await fail(10)).toEqual([...repeat(401, 9), 429]);
});

test('starts the 15 minutes again when every failure so far was taken back', async () => {
  await reserveFailure(database, AUTH_SETTINGS.authSecret, ADA.email);
  // As if the server stopped, or someone else failed, halfway through taking it back.
  await database.update(failedSignIns).set({ count: 0 });
  waitUntil(10);
  expect(await fail(10)).toEqual(repeat(401, 10));
  waitUntil(15);
  expect(await fail(1)).toEqual([429]);
  waitUntil(25);
  expect(await fail(1)).toEqual([401]);
});

test("doesn't store the address someone signs in from", async () => {
  await signIn({});
  const stored = await database.select({ ipAddress: sessions.ipAddress }).from(sessions);
  expect(stored).toEqual([{ ipAddress: null }, { ipAddress: null }]);
});

test("doesn't count attempts against an account when their address is over its limit", async () => {
  expect(await tryAtOnce(9, () => ({ password: WRONG }))).toEqual([...repeat(401, 5), ...repeat(429, 4)]);
  expect(await fail(6)).toEqual([...repeat(401, 5), 429]);
});

test('gives the same answer for both limits, with or without an account', async () => {
  const read = async (response: Response) => [
    response.status,
    [...response.headers],
    await response.text(),
  ];
  const answers = [];
  for (const email of [ADA.email, 'grace@example.com']) {
    await fail(10, email);
    answers.push(await read(await signIn({ email, from: elsewhere() })));
  }
  await tryAtOnce(5, (index) => ({ email: `${index.toString()}@example.com` }));
  answers.push(await read(await signIn({ email: 'new@example.com' })));

  expect(answers[0]?.[0]).toBe(429);
  expect(answers[0]?.[2]).toBe(
    '{"error":{"code":"TOO_MANY_ATTEMPTS","message":"Too many attempts to sign in. Wait 15 minutes, then try again."}}',
  );
  expect(answers[1]).toEqual(answers[0]);
  expect(answers[2]).toEqual(answers[0]);
});

test('keeps open sessions working, and lets them sign out', async () => {
  const [cookie = ''] = (await signIn({})).headers.getSetCookie();
  await tryAtOnce(10, () => ({ password: WRONG }));
  await fail(10);
  expect((await signIn({})).status).toBe(429);
  const headers = { cookie: cookie.split(';')[0] ?? '', origin: AUTH_SETTINGS.publicUrl };
  for (let time = 0; time < 10; time++) {
    const response = await request('/auth/session', { headers });
    expect(await response.json()).toMatchObject({ account: { email: ADA.email } });
  }
  await request('/auth/sign-out', { method: 'POST', headers });
  expect(await (await request('/auth/session', { headers })).json()).toEqual({ account: null });
});

test("doesn't limit setup", async () => {
  await tryAtOnce(6, () => ({}));
  await fail(10);
  await database.$client.query('delete from account');
  expect((await post('/auth/setup', ADA)).status).toBe(200);
});

test('forgets old attempts, and never stores the email', async () => {
  await tryAtOnce(5, (index) => ({ email: `${index.toString()}@example.com`, from: elsewhere() }));
  await signIn({});
  expect(await database.$count(addressAttempts)).toBe(6);
  expect(await database.$count(failedSignIns)).toBe(5);
  expect(JSON.stringify(await database.select().from(failedSignIns))).not.toContain('example');

  waitUntil(1);
  await signIn({ from: '192.0.2.3' });
  expect(await database.$count(addressAttempts)).toBe(1);
  expect(await database.$count(failedSignIns)).toBe(5);
  waitUntil(15);
  await signIn({ from: '192.0.2.3' });
  expect(await database.$count(failedSignIns)).toBe(0);
});

test.each(['address_attempt', 'failed_sign_in', 'session'])(
  'keeps secrets out of the log when the %s table fails, and counts no failure',
  async (table) => {
    const readLog = captureLog();
    await database.$client.query(`alter table ${table} rename to missing`);
    const response = await signIn({});
    await database.$client.query(`alter table missing rename to ${table}`);
    expect(response.status).toBe(500);
    expect(readLog()).toContain('does not exist');
    expectNoSecrets(readLog() + (await response.text()));
    expect(await database.$count(failedSignIns)).toBe(0);
  },
);

/** Finds which address an attempt is counted for. */
async function findAddress(attempt: Attempt) {
  expect((await signIn(attempt)).status).toBe(200);
  const [counted] = await database.select().from(addressAttempts);
  return counted?.key.split('|')[0];
}

const PROXY = '10.0.0.2';
const RANGE = ['10.0.0.0/8', 'fd00::/8'];
test.each([
  ['ignores the header without trusted proxies', PROXY, '203.0.113.5', [], PROXY],
  ['ignores the header from anyone else', '192.0.2.9', '203.0.113.5', RANGE, '192.0.2.9'],
  ['believes a trusted proxy', PROXY, '203.0.113.5', RANGE, '203.0.113.5'],
  ['ignores what the client put in front', PROXY, '1.1.1.1, 10.9.9.9, 203.0.113.5', RANGE, '203.0.113.5'],
  ['skips several trusted proxies', PROXY, '1.1.1.1, 203.0.113.5, 10.0.0.7,fd00::7', RANGE, '203.0.113.5'],
  ['ignores nonsense in front', PROXY, 'nonsense, <>, 203.0.113.5', RANGE, '203.0.113.5'],
  ['knows a proxy with IPv4 written as IPv6', '::ffff:10.0.0.2', '::ffff:203.0.113.5', RANGE, '203.0.113.5'],
  ['treats IPv4 written as IPv6 as IPv4', '::ffff:192.0.2.9', undefined, [], '192.0.2.9'],
  ['counts a whole IPv6 network as one', '2001:db8:1:2:3:4:5:6', undefined, [], '2001:0db8:0001:0002:0000:0000:0000:0000'],
  ['understands local IPv6 addresses', 'fe80::1%en0', undefined, [], 'fe80:0000:0000:0000:0000:0000:0000:0000'],
])('%s', async (_, from, forwardedFor, trustedProxies, expected) => {
  const headers = forwardedFor === undefined ? undefined : { 'x-forwarded-for': forwardedFor };
  expect(await findAddress({ from, headers, trustedProxies })).toBe(expected);
});

// The library calls it 127.0.0.1 in tests and development, and has one shared count otherwise.
test.each([
  ['the connection is already closed', '', '203.0.113.5'],
  ['a trusted proxy sends nonsense', PROXY, '203.0.113.5, nonsense'],
  ['a trusted proxy sends nothing', PROXY, ''],
])('shares one limit when %s', async (_, from, forwardedFor) => {
  const headers = { 'x-forwarded-for': forwardedFor };
  expect(await findAddress({ from, headers, trustedProxies: RANGE })).toBe('127.0.0.1');
});
