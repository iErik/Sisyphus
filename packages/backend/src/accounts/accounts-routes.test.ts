import { eq } from 'drizzle-orm';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../app.ts';
import { applyMigrations, openDatabase } from '../database/database.ts';
import { schema } from '../graphql/schema.ts';
import { DESKTOP_ORIGINS } from '../origins/origins.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { accounts, credentials, sessions } from './accounts-tables.ts';
import { createAuth, type AuthSettings } from './auth.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
const PASSWORD = 'push the boulder up';
const ADA = { name: 'Ada', email: 'ada@example.com', password: PASSWORD };

beforeAll(() =>
  applyMigrations(database, fileURLToPath(new URL('../../migrations', import.meta.url))),
);
afterAll(() => database.$client.end());

beforeEach(async () => {
  vi.restoreAllMocks();
  await database.delete(accounts);
});

async function request(path: string, init?: RequestInit, auth: AuthSettings = AUTH_SETTINGS) {
  const app = createApp({
    database,
    schema,
    queryEditor: false,
    stopping: new AbortController().signal,
    browserOrigins: [auth.publicUrl],
    auth,
  });
  return app.request(path, init);
}

function setUp(body: unknown, origin = AUTH_SETTINGS.publicUrl, auth?: AuthSettings) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return request('/auth/setup', { method: 'POST', headers: { origin }, body: text }, auth);
}

async function isNeeded() {
  return ((await (await request('/auth/setup')).json()) as { needed: boolean }).needed;
}

/** Whose session a cookie belongs to, according to the library. */
async function whoHas(cookie: string) {
  const headers = new Headers({ cookie });
  return (await createAuth(database, AUTH_SETTINGS).api.getSession({ headers }))?.user.email;
}

test('makes the first account the admin, and signs it in with a cookie', async () => {
  expect(await isNeeded()).toBe(true);
  const response = await setUp({ ...ADA, email: 'Ada@Example.com' });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    account: { id: expect.any(String) as string, name: 'Ada', email: 'ada@example.com', role: 'admin' },
  });
  expect(await isNeeded()).toBe(false);

  const cookie = response.headers.get('set-cookie') ?? '';
  expect(cookie).toMatch(/^__Secure-sisyphus\.session_token=[^;]+; Max-Age=2592000; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
  expect(await whoHas(cookie.split(';')[0] ?? '')).toBe('ada@example.com');
  // The library offers the token to scripts in this header.
  expect(response.headers.get('set-auth-token')).toBeNull();
  expect(response.headers.get('cache-control')).toBe('no-store');
});

test("doesn't let anything keep a copy of whether setup is needed", async () => {
  expect((await request('/auth/setup')).headers.get('cache-control')).toBe('no-store');
});

test('refuses a body that is far too large', async () => {
  const response = await setUp({ ...ADA, password: 'a'.repeat(1_000_000) });
  expect(response.status).toBe(413);
  expect(await response.json()).toMatchObject({ error: { code: 'PAYLOAD_TOO_LARGE' } });
  expect(await isNeeded()).toBe(true);
});

test('marks the cookie as secure only when the public address uses HTTPS', async () => {
  const publicUrl = 'http://localhost:5173';
  const response = await setUp(ADA, publicUrl, { ...AUTH_SETTINGS, publicUrl });
  expect(response.headers.get('set-cookie')).toMatch(/^sisyphus\..*; HttpOnly; SameSite=Lax$/);
});

test.each(DESKTOP_ORIGINS)('gives the desktop app at %s a signed token and no cookie', async (origin) => {
  const response = await setUp(ADA, origin);
  const { token } = (await response.json()) as { token: string };
  expect(response.headers.get('set-cookie')).toBeNull();
  const cookie = `__Secure-sisyphus.session_token=${encodeURIComponent(token)}`;
  expect(await whoHas(cookie)).toBe(ADA.email);
  const [stored] = await database.select().from(sessions);
  expect(token).toMatch(/^\w{32}\.[\w+/]{43}=$/);
  expect(token.split('.')[0]).toBe(stored?.token);
});

test('creates one account when more setups arrive at once than there are connections', async () => {
  const count = 3 * database.$client.options.max;
  const responses = await Promise.all(
    Array.from({ length: count }, (_, n) => setUp({ ...ADA, email: `ada${n.toString()}@example.com` })),
  );
  expect(responses.filter(({ status }) => status === 200)).toHaveLength(1);
  expect(responses.filter(({ status }) => status === 409)).toHaveLength(count - 1);
  expect(await database.select({ role: accounts.role }).from(accounts)).toEqual([{ role: 'admin' }]);
});

test('refuses another setup once there is an account', async () => {
  await setUp(ADA);
  const response = await setUp({ ...ADA, email: 'grace@example.com' });
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: { code: 'SETUP_ALREADY_DONE' } });
  expect(await database.$count(accounts)).toBe(1);
});

test("doesn't let a request choose a role", async () => {
  const response = await setUp({ ...ADA, role: 'member' });
  expect(await response.json()).toMatchObject({ account: { role: 'admin' } });

  // Setup always makes an admin, so this checks the library, which will also create the others.
  const grace = { ...ADA, email: 'grace@example.com', role: 'admin' };
  await createAuth(database, AUTH_SETTINGS).api.signUpEmail({ body: grace });
  const [stored] = await database.select().from(accounts).where(eq(accounts.email, grace.email));
  expect(stored?.role).toBe('member');
});

const everyRule = /name must.*email must.*password must/;
test.each([
  ['nothing', '', everyRule],
  ['something other than JSON', 'name=Ada', everyRule],
  ['null', null, everyRule],
  ['a list', [ADA], everyRule],
  ['no fields', {}, everyRule],
  ['wrong types', { name: 1, email: ['ada@example.com'], password: { length: 20 } }, everyRule],
  ['a blank name', { ...ADA, name: ' \t ' }, /^The name must[^.]*\.$/],
  ['a very long name', { ...ADA, name: 'a'.repeat(101) }, /^The name must[^.]*\.$/],
  ['a name that PostgreSQL refuses', { ...ADA, name: 'Ada\0' }, /^The name must[^.]*\.$/],
  ['no email', { ...ADA, email: undefined }, /^The email must[^.]*\.$/],
  ['a short password', { ...ADA, password: 'a'.repeat(11) }, /^The password must[^.]*\.$/],
  ['a very long password', { ...ADA, password: 'a'.repeat(129) }, /^The password must[^.]*\.$/],
])('refuses %s, and says why', async (_, body, message) => {
  const response = await setUp(body);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: 'INVALID_INPUT', message: expect.stringMatching(message) as string },
  });
  expect(await isNeeded()).toBe(true);
});

test.each([
  'ada',
  'ada@example',
  'ada@@example.com',
  ' ada@example.com',
  'Ada <ada@example.com>',
  'ada@example.com, grace@example.com',
  'ada@example.com\n',
  'adа@example.com', // The second "а" is Cyrillic.
  `${'a'.repeat(250)}@example.com`,
])('refuses the email %j', async (email) => {
  expect((await setUp({ ...ADA, email })).status).toBe(400);
});

test.each([
  { ...ADA, email: "ada.o'neil+work@mail.example.co.uk" },
  { ...ADA, name: '  Åsa 李 👩‍🚀  ', password: 'пароль с пробелами 🪨' },
  { ...ADA, name: 'a'.repeat(100), password: 'a'.repeat(128) },
  { ...ADA, password: ' '.repeat(12) },
])('accepts %j', async (details) => {
  const response = await setUp(details);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    account: { name: details.name.trim(), email: details.email },
  });
});

// The library logs the first of these itself, and leaves the others to us.
test.each(['account', 'credential', 'session'])(
  'when saving to the %s table fails, keeps nothing, logs no secrets, and can be tried again',
  async (table) => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
    await database.$client.query(`alter table ${table} add constraint broken check (false)`);
    const response = await setUp(ADA);
    const needed = await isNeeded();
    await database.$client.query(`alter table ${table} drop constraint broken`);

    expect(response.status).toBe(500);
    const answer = await response.text();
    expect(JSON.parse(answer)).toMatchObject({ error: { code: 'INTERNAL_SERVER_ERROR' } });
    expect(needed).toBe(true);
    const logged = spies.flatMap(({ mock }) => mock.calls.flat().map(String)).join('\n');
    expect(logged).toContain(`relation "${table}" violates check constraint`);
    for (const text of [logged, answer]) {
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(ADA.email);
      expect(text).not.toContain(AUTH_SETTINGS.authSecret);
      // The shapes of a token and of a hash.
      expect(text).not.toMatch(/\b\w{32}\b/);
      expect(text).not.toMatch(/[0-9a-f]{64}/);
    }
    expect((await setUp(ADA)).status).toBe(200);
  },
);

test('stores the password only as a hash', async () => {
  await setUp(ADA);
  const [stored] = await database.select().from(credentials);
  expect(stored?.password).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
  expect(JSON.stringify(stored)).not.toContain(PASSWORD);
});
