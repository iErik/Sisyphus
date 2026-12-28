import { buildSchema, getIntrospectionQuery } from 'graphql';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase } from '../database/database.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { FOR_ANYONE } from './access.ts';
import { graphqlRoutes } from './graphql-routes.ts';

const repeat = (count: number, write: (index: number) => string) => Array.from({ length: count }, (_, i) => write(i)).join(' ');

/** About as large as a big API: 100 types of 21 fields each, and an enum with 40 values. */
const schema = buildSchema(`
  type Query { run: Int }
  interface Node { id: ID }
  enum Color { ${repeat(40, (i) => `C${i.toString()}`)} }
  input Filter { color: Color }
  ${repeat(
    100,
    (type) => `"A type with a description, as every type should have." type T${type.toString()} implements Node { id: ID ${repeat(
      20,
      (field) => `"What this field is for, in about one line." f${field.toString()}(a: Filter, b: [Int!] = [1]): [T${field.toString()}!]!`,
    )} }`,
  )}
`);
const run = vi.fn(() => 1);
Object.assign(schema.getQueryType()?.getFields().run ?? {}, { resolve: run, extensions: FOR_ANYONE });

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

const headers = { 'content-type': 'application/json' };
const read = async (query: string) =>
  (await routes.request('/graphql', { method: 'POST', headers, body: JSON.stringify({ query }) })).text();
const ask = async (query: string) => JSON.parse(await read(query)) as { data?: unknown; errors?: { message: string }[] };

const refusal = (message: string) =>
  expect.objectContaining({ message, extensions: { code: 'QUERY_TOO_LARGE' } }) as unknown;
const RENAMED = refusal("Introspection fields can't be renamed, except __type.");

test.each([
  ['__schema', '{ run a: __schema { types { name } } }'],
  ['a field of a type', '{ run __schema { types { a: name } } }'],
  ['a field inside __type', '{ run a: __type(name: "T1") { b: name } }'],
  ['__typename inside a type', '{ run __schema { types { a: __typename } } }'],
  ['a field in an inline fragment', '{ run __schema { ... on __Schema { a: types { name } } } }'],
  ['a field in a fragment', '{ run __schema { types { ...F } } } fragment F on __Type { a: name }'],
  ['900 fields, with one error for all', `{ run __schema { types { fields { ${repeat(900, (i) => `a${i.toString()}: name`)} } } } }`],
])('refuses a query that renames %s', async (_, query) => {
  expect(await ask(query)).toEqual({ errors: [RENAMED] });
  expect(run).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});

test('still lets clients rename __type and everything outside introspection', async () => {
  expect(
    await ask('{ a: run kind: __typename one: __type(name: "T1") { name: name } two: __type(name: "T2") { name } }'),
  ).toEqual({ data: { a: 1, kind: 'Query', one: { name: 'T1' }, two: { name: 'T2' } } });
});

const LISTS = ['fields', 'interfaces', 'possibleTypes', 'inputFields', 'enumValues'];
const pairs = LISTS.flatMap((outer) => LISTS.map((inner) => [inner, outer] as const));

test.each(pairs)('refuses %s inside %s, also through fragments', async (inner, outer) => {
  // What is in these two has a type, and the others are types themselves.
  const inside = (content: string) => (['fields', 'inputFields'].includes(outer) ? `type { ${content} }` : content);
  const list = `${inner} { name }`;
  for (const query of [
    `{ run __schema { types { ${outer} { ${inside(list)} } } } }`,
    `{ run __schema { types { ${outer} { ${inside(`ofType { ... on __Type { ofType { ${list} } } }`)} } } } }`,
    `{ run __type(name: "T1") { ${outer} { ${inside('...A')} } } }
     fragment A on __Type { name ofType { ...B } } fragment B on __Type { ${list} }`,
  ]) {
    // Enum values have no types inside, so GraphQL itself refuses those too.
    const { data, errors } = await ask(query);
    expect(data).toBeUndefined();
    expect(errors).toContainEqual(refusal(`Introspection can't ask for ${inner} inside ${outer}.`));
  }
  expect(run).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});

test('allows lists next to each other, also with one fragment for both', async () => {
  const { data, errors } = await ask(`{ __type(name: "T1") { fields { type { ...F } } interfaces { ...F } } }
    fragment F on __Type { name ofType { name } }`);
  expect(errors).toBeUndefined();
  expect(data).toMatchObject({ __type: { interfaces: [{ name: 'Node', ofType: null }] } });
});

const LOOP = expect.objectContaining({ message: expect.stringMatching(/^Cannot spread fragment "F" within itself/) as string }) as unknown;
const NESTED = refusal("Introspection can't ask for fields inside fields.");

test.each([
  ['itself', 'fragment F on __Type { ofType { ...F } }', [LOOP]],
  ['itself, inside a list', 'fragment F on __Type { fields { type { ...F } } }', [LOOP, NESTED]],
  ['one that uses it', 'fragment F on __Type { ofType { ...G } } fragment G on __Type { ofType { ...F } }', [LOOP]],
])('refuses a fragment that uses %s', async (_, fragments, expected) => {
  const { data, errors } = await ask(`{ run __schema { types { fields { type { ...F } } } } } ${fragments}`);
  expect(data).toBeUndefined();
  expect(errors).toEqual(expect.arrayContaining(expected));
  expect(log).not.toHaveBeenCalled();
});

test('keeps the answers close to the standard one, on a large schema', async () => {
  const standard = await read(
    getIntrospectionQuery({
      specifiedByUrl: true,
      directiveIsRepeatable: true,
      schemaDescription: true,
      inputValueDeprecation: true,
      oneOf: true,
      experimentalDirectiveDeprecation: true,
    }),
  );
  expect(standard).toMatch(/^\{"data":/);

  const texts = '__typename name description';
  const deprecation = 'isDeprecated deprecationReason';
  const type = (levels: number): string =>
    `${texts} kind specifiedByURL isOneOf ${levels > 0 ? `ofType { ${type(levels - 1)} }` : ''}`;
  const withDeprecated = '(includeDeprecated: true)';
  const inputValue = `${texts} defaultValue ${deprecation} type { ${type(3)} }`;
  const args = `args${withDeprecated} { ${inputValue} }`;
  const largest = await read(`{ __schema {
    __typename description queryType { ${type(0)} }
    types {
      ${type(0)}
      fields${withDeprecated} { ${texts} ${deprecation} ${args} type { ${type(3)} } }
      inputFields${withDeprecated} { ${inputValue} }
      interfaces { ${type(0)} }
      possibleTypes { ${type(0)} }
      enumValues${withDeprecated} { ${texts} ${deprecation} }
    }
    directives { ${texts} isRepeatable locations ${args} }
  } }`);
  expect(largest).toMatch(/^\{"data":/);
  expect(largest.length).toBeGreaterThan(standard.length);
  expect(largest.length).toBeLessThan(3 * standard.length);
});
