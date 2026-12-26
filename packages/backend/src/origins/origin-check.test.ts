import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../app.ts';
import { openDatabase } from '../database/database.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { createSampleSchema } from '../testing/sample-schema.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { browserOrigins, DESKTOP_ORIGINS } from './origins.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
afterAll(() => database.$client.end());

const PUBLIC_URL = 'https://sisyphus.example.com';
const ELSEWHERE = 'https://elsewhere.example';

let app: ReturnType<typeof createApp>;
let mutations: { run: number };

beforeEach(() => {
  vi.restoreAllMocks();
  useApp({ isDevelopment: false });
});

function useApp({ isDevelopment }: { isDevelopment: boolean }) {
  const sample = createSampleSchema();
  mutations = sample.mutations;
  app = createApp({
    database,
    schema: sample.schema,
    queryEditor: isDevelopment,
    stopping: new AbortController().signal,
    browserOrigins: browserOrigins({ publicUrl: PUBLIC_URL, port: 3000, isDevelopment }),
    auth: AUTH_SETTINGS,
  });
}

const query = 'mutation { push }';
const json = { type: 'application/json', body: JSON.stringify({ query }) };
const form = {
  type: 'application/x-www-form-urlencoded',
  body: new URLSearchParams({ query }).toString(),
};
const multipart = {
  type: 'multipart/form-data; boundary=edge',
  body: [
    '--edge',
    'content-disposition: form-data; name="operations"',
    '',
    json.body,
    '--edge',
    'content-disposition: form-data; name="map"',
    '',
    '{}',
    '--edge--',
    '',
  ].join('\r\n'),
};
const plainText = { type: 'text/plain', body: json.body };

async function mutate(headers: Record<string, string>, { type, body } = json) {
  return app.request('/graphql', {
    method: 'POST',
    headers: { 'content-type': type, ...headers },
    body,
  });
}

// These need no permission from the server, so a browser sends them for any website.
test.each([
  ['form', form],
  ['multipart form', multipart],
  ['plain text', plainText],
])("doesn't run a mutation that another website sends as a %s", async (_, content) => {
  const response = await mutate({ origin: ELSEWHERE, cookie: 'session=1' }, content);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ error: { code: 'UNKNOWN_ORIGIN' } });
  expect(response.headers.get('vary')).toBe('Origin');
  expect(response.headers.get('access-control-allow-origin')).toBeNull();
  expect(mutations.run).toBe(0);
});

test.each([
  ['form', form],
  ['multipart form', multipart],
])('runs a mutation that Sisyphus itself sends as a %s', async (_, content) => {
  // Shows that the test above passes because of the origin, and not because of a mistake in the body.
  expect((await mutate({ origin: PUBLIC_URL }, content)).status).toBe(200);
  expect(mutations.run).toBe(1);
});

test.each([PUBLIC_URL, ...DESKTOP_ORIGINS])('allows %s', async (origin) => {
  expect((await mutate({ origin, cookie: 'session=1' })).status).toBe(200);
  expect(mutations.run).toBe(1);
});

test.each([
  'null',
  '',
  `${PUBLIC_URL}.elsewhere.example`,
  `https://elsewhere.example/${PUBLIC_URL}`,
  `${PUBLIC_URL}, ${ELSEWHERE}`,
  `${PUBLIC_URL}:8443`,
  'http://sisyphus.example.com',
  'https://example.com',
  'https://tauri.localhost',
  'http://tauri.localhost:3000',
  'tauri://localhost.elsewhere.example',
  'http://localhost:3000',
])('refuses the origin %j', async (origin) => {
  expect((await mutate({ origin })).status).toBe(403);
  expect(mutations.run).toBe(0);
});

test.each(['/health', '/graphql?query={__typename}', '/nowhere'])(
  'refuses another website on %s',
  async (path) => {
    expect((await app.request(path, { headers: { origin: ELSEWHERE } })).status).toBe(403);
  },
);

test('without an origin, allows reading even with a cookie, but not a mutation', async () => {
  const headers = { cookie: 'session=1', accept: 'application/json' };
  expect((await app.request('/health', { headers })).status).toBe(200);
  expect((await app.request('/graphql?query={__typename}', { headers })).status).toBe(200);
  expect((await app.request('/graphql?query=mutation{push}', { headers })).status).toBe(405);
  expect(mutations.run).toBe(0);
});

test('without an origin, allows a mutation only when there is no cookie', async () => {
  expect((await mutate({ cookie: 'session=1' })).status).toBe(403);
  expect(mutations.run).toBe(0);
  expect((await mutate({})).status).toBe(200);
  expect(mutations.run).toBe(1);
});

test("allows the backend's own address in development", async () => {
  useApp({ isDevelopment: true });
  expect((await mutate({ origin: 'http://localhost:3000' })).status).toBe(200);
  expect((await mutate({ origin: 'http://localhost:3001' })).status).toBe(403);
});

test.each(DESKTOP_ORIGINS)('answers the preflight request of %s', async (origin) => {
  const { status, headers } = await app.request('/graphql', {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,content-type',
    },
  });
  expect(status).toBe(204);
  expect(headers.get('access-control-allow-origin')).toBe(origin);
  expect(headers.get('access-control-allow-headers')).toBe('authorization,content-type');
  expect(headers.get('vary')).toContain('Origin');
  expect(headers.get('access-control-allow-credentials')).toBeNull();
});

test('refuses the preflight request of another website', async () => {
  const headers = { origin: ELSEWHERE, 'access-control-request-method': 'POST' };
  expect((await app.request('/graphql', { method: 'OPTIONS', headers })).status).toBe(403);
});

test.each([
  ['an answer', '/graphql?query={__typename}', 200],
  ['live updates', '/graphql?query=subscription{pushes}', 200],
  ['a refused query', '/graphql?query={nothing}', 200],
  ['a missing page', '/nowhere', 404],
  ['a failure', '/broken', 500],
])('lets the desktop app read %s', async (_, path, status) => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  app.get('/broken', () => {
    throw new Error('Broken');
  });
  const [origin = ''] = DESKTOP_ORIGINS;
  const accept = path.includes('subscription') ? 'text/event-stream' : 'application/json';
  const response = await app.request(path, { headers: { origin, accept } });
  expect(response.status).toBe(status);
  expect(response.headers.get('access-control-allow-origin')).toBe(origin);
  expect(response.headers.get('vary')).toContain('Origin');
  expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  await response.body?.cancel();
});

test('gives browsers no cross-origin headers, but tells caches that the origin matters', async () => {
  const { headers } = await mutate({ origin: PUBLIC_URL });
  expect(headers.get('access-control-allow-origin')).toBeNull();
  expect(headers.get('vary')).toContain('Origin');
});
