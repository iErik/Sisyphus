import { GraphQLInt, GraphQLObjectType, GraphQLSchema } from 'graphql';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase } from '../database/database.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { FOR_ANYONE } from './access.ts';
import { graphqlRoutes } from './graphql-routes.ts';

const schema = new GraphQLSchema({
  query: new GraphQLObjectType({
    name: 'Query',
    fields: {
      run: {
        type: GraphQLInt,
        args: { number: { type: GraphQLInt } },
        resolve: (_, { number }: { number?: number }) => number ?? 0,
        extensions: FOR_ANYONE,
      },
      fail: { type: GraphQLInt, resolve: () => JSON.parse('{hunter2}') as number, extensions: FOR_ANYONE },
    },
  }),
});
// Never connects, because nothing here needs the database.
const database = openDatabase('postgres://nobody@127.0.0.1:1/nothing');
const routes = graphqlRoutes({
  database,
  schema,
  queryEditor: false,
  stopping: new AbortController().signal,
  auth: AUTH_SETTINGS,
});
const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

beforeEach(() => {
  log.mockClear();
});
afterAll(() => database.$client.end());

type Fields = Record<string, string>;
const QUERY = 'query ($number: Int) { run(number: $number) }';
const get = (fields: Fields, headers: Fields = {}) =>
  routes.request(`/graphql?${new URLSearchParams({ query: QUERY, ...fields }).toString()}`, { headers });
const sendForm = (fields: Fields, headers: Fields = {}) =>
  routes.request('/graphql', {
    method: 'POST',
    headers: { 'content-type': 'Application/X-WWW-Form-Urlencoded; charset=utf-8', ...headers },
    body: new URLSearchParams({ query: QUERY, ...fields }).toString(),
  });
const WAYS = [
  ['a GET request', get],
  ['a simple form', sendForm],
] as const;

// Yoga picks JSON for all of these, also when the client accepts events too.
const JSON_ACCEPTS = [
  '*/*',
  'application/json',
  'application/graphql-response+json',
  'application/json, text/event-stream',
  'text/event-stream;q=0, application/json',
];
const EVENT_ACCEPTS = ['text/event-stream', 'TEXT/EVENT-STREAM', 'text/*'];

const refusal = (field: string) => ({
  errors: [{ message: `The request's "${field}" isn't valid JSON.`, extensions: { code: 'BAD_REQUEST' } }],
});

test.each(WAYS)('refuses invalid JSON in %s, without logging it', async (_, send) => {
  for (const field of ['variables', 'extensions']) {
    // Node's message about this one would quote all of it.
    for (const text of ['{"p":hunter2}', '{', ' ']) {
      for (const accept of JSON_ACCEPTS) {
        const response = await send({ [field]: text }, { accept });
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual(refusal(field));
      }
    }
  }
  expect(log).not.toHaveBeenCalled();
});

test.each(WAYS)('says so as an event in %s that asks for events', async (_, send) => {
  for (const accept of EVENT_ACCEPTS) {
    const response = await send({ variables: '{"p":hunter2}' }, { accept });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect(await response.text()).toContain(`data: ${JSON.stringify(refusal('variables'))}`);
  }
  expect(log).not.toHaveBeenCalled();
});

test.each(WAYS)('answers %s with valid, empty or missing JSON', async (_, send) => {
  for (const [variables, run] of [['{"number":2}', 2], ['{}', 0], ['', 0], ['null', 0]] as const) {
    const response = await send({ variables, extensions: variables });
    expect([response.status, await response.json()]).toEqual([200, { data: { run } }]);
  }
  expect(await (await send({})).json()).toEqual({ data: { run: 0 } });
});

test.each(WAYS)('leaves JSON of the wrong type in %s to Yoga', async (_, send) => {
  const response = await send({ variables: '[1]' });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    errors: [{ message: expect.stringContaining('"variables"') as string, extensions: { code: 'BAD_REQUEST' } }],
  });
  expect(log).not.toHaveBeenCalled();
});

test('still limits the size of a form', async () => {
  const response = await sendForm({ variables: `{${' '.repeat(1_000_000)}` });
  expect(response.status).toBe(413);
  expect(log).not.toHaveBeenCalled();
});

test('still logs and hides invalid JSON in our own code', async () => {
  const response = await get({ query: '{ fail }' });
  const answer = await response.text();
  expect(answer).toContain('INTERNAL_SERVER_ERROR');
  expect(answer).not.toContain('hunter2');
  expect(log).toHaveBeenCalledOnce();
});
