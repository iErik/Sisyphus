import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { openDatabase } from './database/database.ts';
import { ExpectedError } from './errors.ts';
import { schema } from './graphql/schema.ts';
import { useTestDatabase } from './testing/test-database.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
afterAll(() => database.$client.end());

beforeEach(() => {
  vi.restoreAllMocks();
});

async function fail(work: () => unknown) {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const app = createApp({
    database,
    schema,
    queryEditor: false,
    stopping: new AbortController().signal,
    browserOrigins: [],
  });
  app.get('/failing', async (context) => context.json(await work()));
  const response = await app.request('/failing');
  return { status: response.status, body: await response.text(), logged: log.mock.calls };
}

test("answers a failed query with a 500, and keeps the query's values out of the log", async () => {
  const { status, body, logged } = await fail(() =>
    database.execute(sql`select * from missing where secret = ${'hunter2'}`),
  );
  expect(status).toBe(500);
  expect(JSON.parse(body)).toEqual({
    error: { code: 'INTERNAL_SERVER_ERROR', message: 'Something went wrong on the server' },
  });
  expect(logged).toEqual([
    ['Unexpected error in a request:', 'A query failed: relation "missing" does not exist'],
  ]);
});

test('answers an expected error with its code and message, and logs nothing', async () => {
  const { status, body, logged } = await fail(() => {
    throw new ExpectedError('NOT_FOUND', 'There is no such boulder');
  });
  expect(status).toBe(400);
  expect(JSON.parse(body)).toEqual({
    error: { code: 'NOT_FOUND', message: 'There is no such boulder' },
  });
  expect(logged).toEqual([]);
});
