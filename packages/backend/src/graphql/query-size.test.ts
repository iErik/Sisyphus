import {
  GraphQLInt,
  GraphQLObjectType,
  GraphQLScalarType,
  GraphQLSchema,
  GraphQLString,
  parse,
} from 'graphql';
import { createYoga, type Plugin } from 'graphql-yoga';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase } from '../database/database.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { FOR_ANYONE } from './access.ts';
import { graphqlRoutes } from './graphql-routes.ts';
import { limitQuerySize } from './query-size.ts';

const run = vi.fn((_: unknown, { text = '' }: { text?: string }) => text.length);
const subscribe = vi.fn(async function* () {
  yield await Promise.resolve({ ticks: 1 });
});
const Query: GraphQLObjectType = new GraphQLObjectType({
  name: 'Query',
  fields: () => ({
    run: {
      type: GraphQLInt,
      args: { text: { type: GraphQLString }, any: { type: new GraphQLScalarType({ name: 'Any' }) } },
      resolve: run,
      extensions: FOR_ANYONE,
    },
    self: { type: Query, resolve: () => ({}), extensions: FOR_ANYONE },
  }),
});
const Subscription = new GraphQLObjectType({
  name: 'Subscription',
  fields: { ticks: { type: GraphQLInt, subscribe, extensions: FOR_ANYONE } },
});
const schema = new GraphQLSchema({ query: Query, subscription: Subscription });

// Never connects, because nothing here needs the database.
const database = openDatabase('postgres://nobody@127.0.0.1:1/nothing');
const routes = graphqlRoutes({
  database,
  schema,
  queryEditor: false,
  stopping: new AbortController().signal,
  auth: AUTH_SETTINGS,
});
const log = vi.spyOn(console, 'error');

beforeEach(() => {
  vi.clearAllMocks();
});
afterAll(() => database.$client.end());

const post = (body: BodyInit, headers = {}): RequestInit => ({ method: 'POST', body, headers });
const json = (body: object) => post(JSON.stringify(body), { 'content-type': 'application/json' });
/** Refused queries get the status 200 too, like every answer from GraphQL. */
const read = async (init: RequestInit, search = '') => {
  const response = await routes.request(`/graphql${search}`, init);
  expect(response.status).toBe(200);
  return response.text();
};
const ask = async (query: string, variables = {}) => JSON.parse(await read(json({ query, variables }))) as unknown;

const refusal = (message: string) => ({ errors: [{ message, extensions: { code: 'QUERY_TOO_LARGE' } }] });
const TOO_MANY_TOKENS = refusal('The query has too many words and symbols. The limit is 10000.');
const TOO_DEEP = refusal('The query has too many levels of brackets. The limit is 100.');

/** A query with this many words and symbols. Nine of them are outside the list. */
const withTokens = (count: number) => `{ run(any: [${'1 '.repeat(count - 9)}]) }`;

test('answers a query with 10,000 words and symbols, and refuses one more', async () => {
  // Neither comments nor commas count.
  expect(await ask(`# A comment\n${withTokens(10_000).replaceAll('1 ', '1, ')}`)).toEqual({ data: { run: 0 } });
  expect(run).toHaveBeenCalledOnce();
  expect(await ask(withTokens(10_001))).toEqual(TOO_MANY_TOKENS);
  expect(run).toHaveBeenCalledOnce();
  expect(log).not.toHaveBeenCalled();
});

const nest = (open: string, inside: string, close: string, levels: number) =>
  open.repeat(levels) + inside + close.repeat(levels);

test.each<[string, (levels: number) => string]>([
  ['fields', (levels) => `{ ${nest('self { ', 'run', ' }', levels - 1)} }`],
  ['lists', (levels) => `{ run(any: ${nest('[', '1', ']', levels - 2)}) }`],
  ['objects', (levels) => `{ run(any: ${nest('{ a: ', '1', ' }', levels - 2)}) }`],
  ['variable types', (levels) => `query ($a: ${nest('[', 'Int', ']', levels - 1)}) { run }`],
])('accepts 100 levels of brackets in %s, and refuses more', async (_, query) => {
  // The parser and the rules for valid queries still see it, so an unused variable is a problem.
  expect(JSON.stringify(await ask(query(100)))).toMatch(/^\{"data":|is never used/);
  for (const levels of [101, 5000]) expect(await ask(query(levels))).toEqual(TOO_DEEP);
  expect(log).not.toHaveBeenCalled();
});

test('counts only the brackets that are open at the same time', async () => {
  expect(await ask(`{ run(any: [${'[] '.repeat(200)}]) }`)).toEqual({ data: { run: 0 } });
});

test('counts brackets from zero, even after some that close nothing', async () => {
  expect(await ask(`}}${'{ self '.repeat(101)}`)).toEqual(TOO_DEEP);
});

test('refuses a query without parsing it', async () => {
  const parseQuery = vi.fn(parse);
  const watchParser: Plugin = {
    onParse: ({ setParseFn }) => {
      setParseFn(parseQuery);
    },
  };
  const yoga = createYoga({ schema, logging: false, plugins: [watchParser, limitQuerySize] });
  const send = (query: string) => yoga.fetch('http://localhost/graphql', json({ query }));
  await send('{ run }');
  expect(parseQuery).toHaveBeenCalledOnce();
  await send(withTokens(10_001));
  await send('{ self '.repeat(101));
  expect(parseQuery).toHaveBeenCalledOnce();
});

test.each(['{ run', '{ run ^ }', '{ run(text: "a', '} {', `{ } ${'a '.repeat(9_000)} ^`])(
  "leaves the message about a syntax error to the parser, for '%.20s'",
  async (query) => {
    expect(await ask(query)).toMatchObject({
      errors: [{ message: expect.stringMatching(/^Syntax Error: /) as string, extensions: { code: 'GRAPHQL_PARSE_FAILED' } }],
    });
  },
);

test('reports the first syntax error, even if a later one makes counting impossible', async () => {
  expect(await ask('{ run } a ^')).toMatchObject({ errors: [{ message: 'Syntax Error: Unexpected Name "a".' }] });
});

test('accepts a text of several hundred KB, in the query or in a variable', async () => {
  const text = 'push the boulder up '.repeat(20_000);
  expect(await ask(`{ run(text: "${text}") }`)).toEqual({ data: { run: text.length } });
  expect(await ask(`{ run(text: """${text}""") }`)).toEqual({ data: { run: text.length } });
  expect(await ask('query ($text: String) { run(text: $text) }', { text })).toEqual({ data: { run: text.length } });
});

const formData = (query: string) => {
  const form = new FormData();
  form.set('operations', JSON.stringify({ query }));
  form.set('map', '{}');
  return form;
};
const search = (query: string) => `?${new URLSearchParams({ query }).toString()}`;
const EVENTS = { accept: 'text/event-stream' };

test.each<[string, (query: string) => Promise<string>]>([
  ['JSON', (query) => read(json({ query }))],
  ['GraphQL', (query) => read(post(query, { 'content-type': 'application/graphql' }))],
  ['a simple form', (query) => read(post(new URLSearchParams({ query })))],
  ['a form with files', (query) => read(post(formData(query)))],
  ['an address', (query) => read({}, search(query))],
])('refuses a query sent as %s, also the second time', async (_, sendQuery) => {
  expect(JSON.parse(await sendQuery('{ run }'))).toEqual({ data: { run: 0 } });
  // Yoga remembers the queries that it has parsed.
  for (let time = 1; time <= 2; time += 1) {
    expect(JSON.parse(await sendQuery(withTokens(10_001)))).toEqual(TOO_MANY_TOKENS);
  }
  expect(run).toHaveBeenCalledOnce();
});

test.each<[string, (query: string) => Promise<string>]>([
  ['POST', (query) => read({ ...json({ query }), headers: { 'content-type': 'application/json', ...EVENTS } })],
  ['GET', (query) => read({ headers: EVENTS }, search(query))],
])('refuses a subscription over %s before it starts', async (_, sendQuery) => {
  expect(await sendQuery('subscription { ticks }')).toContain('{"data":{"ticks":1}}');
  subscribe.mockClear();
  const events = await sendQuery(`subscription { ticks ${'ticks '.repeat(10_000)} }`);
  expect(events).toContain(`event: next\ndata: ${JSON.stringify(TOO_MANY_TOKENS)}\n\nevent: complete`);
  expect(subscribe).not.toHaveBeenCalled();
});
