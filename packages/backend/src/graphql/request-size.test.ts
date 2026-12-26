import { GraphQLInt, GraphQLObjectType, GraphQLSchema } from 'graphql';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { startServer, type Server } from '../server.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { FOR_ANYONE } from './access.ts';

const LIMIT = 1_000_000;
const run = vi.fn(() => 1);
const schema = new GraphQLSchema({
  query: new GraphQLObjectType({
    name: 'Query',
    fields: { run: { type: GraphQLInt, resolve: run, extensions: FOR_ANYONE } },
  }),
});

const { url } = useTestDatabase();
let server: Server;

beforeAll(async () => {
  server = await startServer(
    { databaseUrl: url, port: 0, ...AUTH_SETTINGS, isDevelopment: false },
    { schema },
  );
});

afterAll(() => server.close());

beforeEach(() => {
  run.mockClear();
});

/** Sends a query in a body of an exact size, over a real connection. */
async function send(query: string, size: number, isDeclared: boolean) {
  // Each é is two bytes, so counting characters instead of bytes would let too much through.
  const start = `{"query":"${query}","operationName":null,"extensions":{"padding":"${'é'.repeat(1000)}`;
  const end = '"}}';
  const body = start + ' '.repeat(size - Buffer.byteLength(start + end)) + end;
  const response = await fetch(`http://127.0.0.1:${server.port.toString()}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // Without knowing the size of a stream, fetch can't send a `Content-Length`.
    ...(isDeclared ? { body } : { body: new Blob([body]).stream(), duplex: 'half' as const }),
  });
  return { status: response.status, answer: (await response.json()) as unknown };
}

test.each([
  ['that says its size', true],
  ["that doesn't say its size", false],
])('answers a request %s up to 1 MB, and refuses it above that', async (_, isDeclared) => {
  const log = vi.spyOn(console, 'error');
  expect(await send('{ run }', LIMIT, isDeclared)).toEqual({ status: 200, answer: { data: { run: 1 } } });
  expect(run).toHaveBeenCalledTimes(1);

  // Parsing the second query would give an error about its syntax instead.
  for (const query of ['{ run }', '{ run']) {
    expect(await send(query, LIMIT + 1, isDeclared)).toMatchObject({
      status: 413,
      answer: { errors: [{ extensions: { code: 'REQUEST_ENTITY_TOO_LARGE' } }] },
    });
  }
  expect(run).toHaveBeenCalledTimes(1);
  expect(log).not.toHaveBeenCalled();
});
