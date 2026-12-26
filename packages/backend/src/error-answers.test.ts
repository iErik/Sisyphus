import { sql } from 'drizzle-orm';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { openDatabase } from './database/database.ts';
import { ExpectedError } from './errors.ts';
import { schema } from './graphql/schema.ts';
import { AUTH_SETTINGS } from './testing/auth-settings.ts';
import { useTestDatabase } from './testing/test-database.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
afterAll(() => database.$client.end());

beforeEach(() => {
  vi.restoreAllMocks();
});

function createTestApp() {
  return createApp({
    database,
    schema,
    queryEditor: false,
    stopping: new AbortController().signal,
    browserOrigins: [],
    auth: AUTH_SETTINGS,
  });
}

async function fail(work: () => unknown) {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const app = createTestApp();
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
  expect(status).toBe(404);
  expect(JSON.parse(body)).toEqual({
    error: { code: 'NOT_FOUND', message: 'There is no such boulder' },
  });
  expect(logged).toEqual([]);
});

test('answers an expected error without a status of its own with a 400', async () => {
  const { status } = await fail(() => {
    throw new ExpectedError('TOO_HEAVY', 'The boulder is too heavy');
  });
  expect(status).toBe(400);
});

test.each([
  [new HTTPException(401), 401, 'UNAUTHORIZED', 'Unauthorized'],
  [new HTTPException(403, { message: 'Not yours' }), 403, 'FORBIDDEN', 'Not yours'],
])("keeps the status of Hono's own refusal: %s", async (error, status, code, message) => {
  const answer = await fail(() => {
    throw error;
  });
  expect(answer.status).toBe(status);
  expect(JSON.parse(answer.body)).toEqual({ error: { code, message } });
  expect(answer.logged).toEqual([]);
});

test('answers a body that is too large with a 413', async () => {
  const app = createTestApp();
  app.post('/small', bodyLimit({ maxSize: 2 }), (context) => context.text('ok'));
  const response = await app.request('/small', {
    method: 'POST',
    headers: { 'content-length': '7' },
    body: 'boulder',
  });
  expect(response.status).toBe(413);
  expect(await response.json()).toMatchObject({ error: { code: 'PAYLOAD_TOO_LARGE' } });
});

test("treats Hono's server errors like any other failure", async () => {
  const { status, body, logged } = await fail(() => {
    throw new HTTPException(503, { message: 'hunter2' });
  });
  expect(status).toBe(500);
  expect(body).not.toContain('hunter2');
  expect(logged).toHaveLength(1);
});

test('answers an unknown address with a 404 as JSON', async () => {
  const response = await createTestApp().request('/nowhere');
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
});
