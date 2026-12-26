import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request as send, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { text } from 'node:stream/consumers';
import { getRequestListener } from '@hono/node-server';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../app.ts';
import { openDatabase } from '../database/database.ts';
import { schema } from '../graphql/schema.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { checkWebUi } from './web-ui-routes.ts';

const PAGE = '<!doctype html><title>Sisyphus</title>';
const NOT_FOUND = { error: { code: 'NOT_FOUND', message: 'There is nothing at this address' } };
let outside: string;
let folder: string;

beforeAll(async () => {
  outside = await mkdtemp(join(tmpdir(), 'sisyphus-web-ui-'));
  folder = join(outside, 'dist');
  await mkdir(join(folder, 'assets'), { recursive: true });
  await writeFile(join(outside, 'private.txt'), 'private');
  await writeFile(join(folder, 'index.html'), PAGE);
  await writeFile(join(folder, 'icon.svg'), '<svg/>');
  await writeFile(join(folder, 'assets', 'index-abc123.js'), 'start()');
});

afterAll(() => rm(outside, { recursive: true }));

function createServerApp(webUiFolder?: string) {
  return createApp({
    // Nothing here needs the database, so this never connects.
    database: openDatabase('postgres://nobody@127.0.0.1:1/nothing'),
    schema,
    queryEditor: false,
    stopping: new AbortController().signal,
    browserOrigins: [AUTH_SETTINGS.publicUrl],
    auth: AUTH_SETTINGS,
    webUiFolder,
  });
}

/** Opens an address the way a browser does. */
function open(path: string, init: RequestInit = {}, webUiFolder: string | undefined = folder) {
  const headers = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
  return createServerApp(webUiFolder).request(path, { headers, ...init });
}

test.each(['/', '/projects/SIS/issues', '/authors', '/index.html'])('opens the page at %s', async (path) => {
  const response = await open(path);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe(PAGE);
  expect(response.headers.get('content-type')).toContain('text/html');
  expect(response.headers.get('cache-control')).toBe('no-cache');
});

test('also finds the web UI when the folder is relative', async () => {
  const path = relative('.', folder);
  expect(path).toMatch(/^\.\./);
  expect(await (await open('/projects', {}, path)).text()).toBe(PAGE);
  expect(await (await open('/icon.svg', {}, path)).text()).toBe('<svg/>');
});

test.each([
  ['/assets/index-abc123.js', 'text/javascript', 'public, max-age=31536000, immutable'],
  ['/icon.svg', 'image/svg+xml', 'no-cache'],
])('serves %s', async (path, type, caching) => {
  const response = await open(path, { headers: { accept: '*/*' } });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain(type);
  expect(response.headers.get('cache-control')).toBe(caching);
});

test.each(['/auth', '/auth/nothing', '/graphql/nothing', '/health/nothing'])(
  'gives an API error at %s, even to a browser',
  async (path) => {
    const response = await open(path);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(NOT_FOUND);
  },
);

test.each([
  ['a script', '/nothing', { headers: { accept: '*/*' } }],
  ['a file of an older version', '/assets/index-old.js', { headers: { accept: '*/*' } }],
  ['a form', '/nothing', { method: 'POST' }],
])('gives an API error to %s', async (_, path, init) => {
  const response = await open(path, init);
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual(NOT_FOUND);
});

test('protects the web UI, and leaves the API and HTTPS settings alone', async () => {
  const { headers } = await open('/');
  expect(headers.get('content-security-policy')).toContain("default-src 'self'");
  expect(headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  expect(headers.get('x-content-type-options')).toBe('nosniff');
  expect(headers.get('strict-transport-security')).toBeNull();
  expect((await open('/auth/nothing')).headers.get('content-security-policy')).toBeNull();
});

test('serves no web UI without a folder', async () => {
  const app = createServerApp();
  expect((await app.request('/', { headers: { accept: 'text/html' } })).status).toBe(404);
});

test('names the folder when it holds no web UI', () => {
  expect(() => { checkWebUi(outside); }).toThrow(`there is no index.html in ${outside}`);
});

// Over HTTP, because creating a `Request` already removes the dots.
test('never serves a file from outside the folder', async () => {
  const listener = getRequestListener(createServerApp(folder).fetch);
  const server = createServer((request, response) => void listener(request, response));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const get = async (path: string) => {
    const [response] = (await once(send({ port, path, host: '127.0.0.1' }).end(), 'response')) as [IncomingMessage];
    return { status: response.statusCode, body: await text(response) };
  };
  try {
    expect((await get('/icon.svg')).body).toBe('<svg/>');
    for (const up of ['..', '%2e%2e', '..%2f', '%2e%2e%2f', '..%5c', '..\\', 'assets/../..', '/', '%00', '..%00']) {
      const { status, body } = await get(`/${up}/private.txt`);
      expect.soft(status, up).toBeGreaterThanOrEqual(400);
      expect.soft(body, up).not.toContain('private');
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
