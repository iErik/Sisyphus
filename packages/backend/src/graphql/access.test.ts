import { isInterfaceType, isObjectType, parse, type GraphQLSchema } from 'graphql';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { sessions } from '../accounts/accounts-tables.ts';
import { DESKTOP_ORIGINS } from '../origins/origins.ts';
import { ADA, captureLog, expectNoSecrets, useAccountsApp } from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { createSampleSchema } from '../testing/sample-schema.ts';
import { FOR_ACCOUNTS, FOR_ANYONE, needsAccount } from './access.ts';
import { createBuilder } from './builder.ts';
import { schema as publicSchema } from './schema.ts';

const sample = createSampleSchema();
const { database, request, post } = useAccountsApp(sample.schema);
const DAY = 24 * 60 * 60 * 1000;
const [DESKTOP = ''] = DESKTOP_ORIGINS;
const REFUSAL = { errors: [{ message: 'Sign in to do this.', extensions: { code: 'NOT_SIGNED_IN' } }] };

beforeEach(async () => {
  sample.mutations.run = 0;
  await post('/auth/setup', ADA);
});

/** Signs in, and gives the headers that a browser or the desktop app then sends. */
async function signIn(way: string): Promise<Record<string, string>> {
  if (way === 'cookie') {
    const response = await post('/auth/sign-in', ADA);
    return { origin: AUTH_SETTINGS.publicUrl, cookie: response.headers.getSetCookie()[0]?.split(';')[0] ?? '' };
  }
  const { token } = (await (await post('/auth/sign-in', ADA, DESKTOP)).json()) as { token: string };
  return { origin: DESKTOP, authorization: `Bearer ${token}` };
}

function ask(query: string, headers: Record<string, string> = {}) {
  return request('/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ query }),
  });
}

/** Top-level fields that don't say who may use them. */
function undecided(schema: GraphQLSchema): string[] {
  const roots = [schema.getQueryType(), schema.getMutationType(), schema.getSubscriptionType()];
  return roots.flatMap((root) =>
    Object.values(root?.getFields() ?? {})
      .filter(({ extensions }) => ![FOR_ANYONE.access, FOR_ACCOUNTS.access].includes(extensions['access'] as string))
      .map(({ name }) => `${String(root)}.${name}`),
  );
}

test('every top-level field says who may use it', () => {
  expect(undecided(publicSchema)).toEqual([]);
  const builder = createBuilder();
  builder.queryType({ fields: (t) => ({ forgotten: t.int({ resolve: () => 1 }) }) });
  expect(undecided(builder.toSchema())).toEqual(['Query.forgotten']);
});

test('only the version of the server is for anyone', () => {
  const types = Object.values(publicSchema.getTypeMap());
  const open = types.filter((type) => isObjectType(type) || isInterfaceType(type)).flatMap((type) =>
    Object.values(type.getFields())
      .filter(({ extensions }) => extensions['access'] === FOR_ANYONE.access)
      .map(({ name }) => `${type.name}.${name}`),
  );
  expect(open.sort()).toEqual(['Query.server', 'Server.version']);
});

describe('someone who is signed out', () => {
  test.each([
    '{ mine }',
    '{ undecided }',
    '{ missing mine }',
    '{ boulders(count: 1) { id secret } }',
    '{ ...Outer } fragment Outer on Query { ...Inner } fragment Inner on Query { other: mine }',
    '{ missing mine @include(if: false) }',
    'mutation { push pushAsAccount }',
  ])('is refused %s, before anything runs', async (query) => {
    const queries = vi.spyOn(database.$client, 'query');
    expect(await (await ask(query)).json()).toEqual(REFUSAL);
    expect(queries).not.toHaveBeenCalled();
    expect(sample.mutations.run).toBe(0);
  });

  test('is refused live updates before they start', async () => {
    const headers = { accept: 'text/event-stream' };
    const response = await request('/graphql?query=subscription{pushesForAccounts}', { headers });
    expect(await response.text()).toContain('"NOT_SIGNED_IN"');
    expect(sample.activity.opened).toBe(0);
  });

  test('can use what is for anyone, without a database lookup', async () => {
    const queries = vi.spyOn(database.$client, 'query');
    const headers = { cookie: '__Secure-sisyphus.session_token=anything', origin: AUTH_SETTINGS.publicUrl };
    expect(await (await ask('mutation { push }', headers)).json()).toEqual({ data: { push: 1 } });
    expect(queries).not.toHaveBeenCalled();
  });

  test.each([
    ['{ server { version } }', false],
    ['{ __typename __schema { types { name fields { name } } } }', false],
    ['{ accounts { name } }', true],
  ])('in the public API, needs an account for %s: %j', (query, expected) => {
    expect(needsAccount(publicSchema, parse(query))).toBe(expected);
  });
});

test.each([['A', false], ['B', true], ['C', true], [undefined, true]])(
  'looks only at the operation that runs: %s',
  (name, expected) => {
    const document = parse('query A { server { version } } query B { accounts { name } }');
    expect(needsAccount(publicSchema, document, name)).toBe(expected);
  },
);

describe.each(['cookie', 'header'])('with the token in the %s', (way) => {
  test('knows the account until it signs out', async () => {
    const headers = await signIn(way);
    expect(await (await ask('{ mine }', headers)).json()).toEqual({ data: { mine: ADA.email } });
    await request('/auth/sign-out', { method: 'POST', headers });
    expect(await (await ask('{ mine }', headers)).json()).toEqual(REFUSAL);
  });

  test('renews the session', async () => {
    const headers = await signIn(way);
    await database.update(sessions).set({ expiresAt: new Date(Date.now() + 10 * DAY) });
    const response = await ask('{ mine }', headers);
    expect(response.headers.getSetCookie()).toHaveLength(way === 'cookie' ? 1 : 0);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const ends = (await database.select().from(sessions)).map(({ expiresAt }) => expiresAt.getTime());
    expect((Math.max(...ends) - Date.now()) / DAY).toBeCloseTo(30, 1);
  });
});

test('refuses a request when it cannot look up the session', async () => {
  const headers = await signIn('cookie');
  const readLog = captureLog();
  await database.$client.query('alter table session rename to missing');
  const response = await ask('mutation { pushAsAccount }', headers);
  await database.$client.query('alter table missing rename to session');
  expect(await response.json()).toMatchObject({
    errors: [{ extensions: { code: 'INTERNAL_SERVER_ERROR' } }],
  });
  expect(sample.mutations.run).toBe(0);
  expectNoSecrets(readLog());
});

test('refuses a change sent from another site with a valid cookie', async () => {
  const headers = await signIn('cookie');
  const elsewhere = await ask('mutation { pushAsAccount }', { ...headers, origin: 'https://elsewhere.example' });
  expect(elsewhere.status).toBe(403);
  expect(sample.mutations.run).toBe(0);
  await ask('mutation { pushAsAccount }', headers);
  expect(sample.mutations.run).toBe(1);
});
