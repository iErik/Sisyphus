import { getIntrospectionQuery, type GraphQLSchema } from 'graphql';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import backend from '../../package.json' with { type: 'json' };
import { openDatabase, type Database } from '../database/database.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { createSampleSchema, SAMPLE_TABLES } from '../testing/sample-schema.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { graphqlRoutes, type GraphqlOptions } from './graphql-routes.ts';
import { schema as publicSchema } from './schema.ts';

const { url } = useTestDatabase();
const sample = createSampleSchema().schema;
let database: Database;

beforeAll(async () => {
  database = openDatabase(url);
  await database.$client.query(SAMPLE_TABLES);
});

afterAll(() => database.$client.end());

beforeEach(() => {
  vi.restoreAllMocks();
});

function createRoutes(
  schema: GraphQLSchema,
  { queryEditor = false, stopping = new AbortController().signal, sourceUrl }: Partial<GraphqlOptions> = {},
) {
  return graphqlRoutes({ database, schema, queryEditor, stopping, auth: AUTH_SETTINGS, sourceUrl });
}

interface Answer {
  data?: unknown;
  errors?: { message: string; extensions?: { code?: string } }[];
}

async function send(
  schema: GraphQLSchema,
  query: string,
  { headers = {}, variables = {} }: { headers?: Record<string, string>; variables?: object } = {},
) {
  const response = await createRoutes(schema).request('/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ query, variables }),
  });
  return { headers: response.headers, answer: (await response.json()) as Answer };
}

function aliases(count: number, field: string) {
  return Array.from({ length: count }, (_, index) => `a${index.toString()}: ${field}`).join(' ');
}

test('gives the version of the server', async () => {
  const { answer } = await send(publicSchema, '{ server { version } }');
  expect(answer).toEqual({ data: { server: { version: backend.version } } });
});

test.each([
  [undefined, 'https://github.com/iErik/Sisyphus'],
  ['https://git.example.com/fork', 'https://git.example.com/fork'],
])('with the source code at %s, sends people to %s', async (sourceUrl, expected) => {
  const response = await createRoutes(publicSchema, { sourceUrl }).request('/graphql?query={server{sourceUrl}}');
  expect(await response.json()).toEqual({ data: { server: { sourceUrl: expected } } });
});

test('lets clients read the schema', async () => {
  const query = getIntrospectionQuery({
    descriptions: true,
    specifiedByUrl: true,
    directiveIsRepeatable: true,
    schemaDescription: true,
    inputValueDeprecation: true,
    experimentalDirectiveDeprecation: true,
    oneOf: true,
  });
  const { answer } = await send(publicSchema, query);
  expect(answer.errors).toBeUndefined();
  expect(answer.data).toHaveProperty('__schema');
});

test('loads related records with as many database queries for a long list as for a short one', async () => {
  const queries = vi.spyOn(database.$client, 'query');
  const countQueries = async (count: number) => {
    queries.mockClear();
    const { answer } = await send(
      sample,
      `{ boulders(count: ${count.toString()}) { id hill { height } } }`,
    );
    const boulders = Array.from({ length: count }, (_, index) => ({
      id: index + 1,
      hill: { height: (index + 1) * 100 },
    }));
    expect(answer).toEqual({ data: { boulders } });
    return queries.mock.calls.length;
  };
  expect(await countQueries(2)).toBe(2);
  expect(await countQueries(50)).toBe(2);
});

test.each([
  ['depth', `{ boulders(count: 1) ${'{ self '.repeat(10)} { id } ${'}'.repeat(10)} }`],
  ['cost', '{ boulders(count: 1) { neighbors { neighbors { neighbors { id } } } } }'],
])('refuses a query over the %s limit before loading anything', async (limit, query) => {
  const queries = vi.spyOn(database.$client, 'query');
  const { answer } = await send(sample, query);
  expect(answer.errors?.[0]).toMatchObject({
    message: expect.stringContaining(limit) as string,
    extensions: { code: 'QUERY_TOO_LARGE' },
  });
  expect(queries).not.toHaveBeenCalled();
});

test.each([
  ['', `{ ${aliases(1001, '__typename')} }`],
  [
    ' in a repeated fragment',
    `{ ${aliases(501, '__schema { ...Kind }')} } fragment Kind on __Schema { __typename }`,
  ],
])("counts GraphQL's own fields%s", async (_, query) => {
  const { answer } = await send(publicSchema, query);
  expect(answer.data).toBeUndefined();
  expect(answer.errors?.[0]).toMatchObject({
    message: expect.stringMatching(/^The query has \d+ fields/) as string,
    extensions: { code: 'QUERY_TOO_LARGE' },
  });
});

test('refuses a fragment that uses itself', async () => {
  const { answer } = await send(publicSchema, '{ ...Loop } fragment Loop on Query { ...Loop }');
  expect(answer.errors?.[0]?.message).toContain('Cannot spread fragment "Loop" within itself');
});

test.each([
  ['Int!', { count: 'many' }],
  ['Int!', {}],
  ['Int = 1', { count: null }],
])('tells clients when a variable of type %s is wrong: %j', async (type, variables) => {
  const log = vi.spyOn(console, 'error');
  const query = `query ($count: ${type}) { boulders(count: $count) { id } }`;
  const { answer } = await send(sample, query, { variables });
  expect(answer.errors?.[0]?.message).toMatch(/"\$count".*(invalid value|not to be null)/);
  expect(log).not.toHaveBeenCalled();
});

test('gives clients the code and message of an expected error', async () => {
  const log = vi.spyOn(console, 'error');
  const { answer } = await send(sample, '{ missing }');
  expect(answer.errors).toEqual([
    expect.objectContaining({
      message: 'There is no such boulder',
      extensions: { code: 'NOT_FOUND' },
    }),
  ]);
  expect(log).not.toHaveBeenCalled();
});

test.each([
  '{ broken }',
  '{ brokenLibrary(path: false) }',
  '{ brokenLibrary(path: true) }',
])('hides the unexpected error in %s from clients and logs it once', async (query) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { answer } = await send(sample, query);
  expect(answer.errors?.[0]).toMatchObject({
    message: 'Something went wrong on the server',
    extensions: { code: 'INTERNAL_SERVER_ERROR' },
  });
  expect(JSON.stringify(answer)).not.toContain('hunter2');
  expect(log).toHaveBeenCalledOnce();
  // The message and the stack, to find the mistake with.
  expect(log.mock.lastCall?.[1]).toMatch(/Error: The password is hunter2\n +at .*sample-schema\.ts/);
});

test("logs which field's database query failed, without its values", async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { answer } = await send(sample, '{ boulder: failedQuery }');
  expect(answer.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
  expect(JSON.stringify(answer)).not.toContain('hunter2');
  expect(log.mock.calls).toEqual([
    [
      'Unexpected error in a GraphQL request at boulder:',
      'A query failed: relation "missing" does not exist',
    ],
  ]);
});

test("doesn't let other websites read answers", async () => {
  const { headers } = await send(publicSchema, '{ server { version } }', {
    headers: { origin: 'https://elsewhere.example' },
  });
  expect(headers.get('access-control-allow-origin')).toBeNull();
});

test.each([
  [true, 200],
  [false, 406],
])('with the query editor set to %j, answers a browser with %i', async (queryEditor, status) => {
  const response = await createRoutes(publicSchema, { queryEditor }).request('/graphql', {
    headers: { accept: 'text/html' },
  });
  expect(response.status).toBe(status);
});

test('ends a subscription that was still being set up when the shutdown started', async () => {
  const routes = createRoutes(sample, { stopping: AbortSignal.abort() });
  const headers = { accept: 'text/event-stream' };
  const response = await routes.request('/graphql?query=subscription{pushes}', { headers });
  expect(response.headers.get('content-type')).toContain('text/event-stream');
  // This never finishes if the subscription stays open.
  await response.text();
});
