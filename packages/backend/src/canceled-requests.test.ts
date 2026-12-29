import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { getRequestListener } from '@hono/node-server';
import { afterAll, expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { openDatabase } from './database/database.ts';
import { FOR_ANYONE } from './graphql/access.ts';
import { createBuilder } from './graphql/builder.ts';
import { captureLog } from './testing/accounts-app.ts';
import { AUTH_SETTINGS } from './testing/auth-settings.ts';
import { useTestDatabase } from './testing/test-database.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
afterAll(() => database.$client.end());

/**
 * Sends a request over a real connection, and closes it once the server works on it. Only then the work
 * ends, with an error if one is given. Gives everything that the server logged.
 */
async function cancel(request: string, error?: Error): Promise<string> {
  const log = captureLog();
  const started = Promise.withResolvers<undefined>();
  const canceled = Promise.withResolvers<undefined>();
  const work = async () => {
    started.resolve(undefined);
    await canceled.promise;
    if (error) throw error;
    return 1;
  };
  const builder = createBuilder();
  builder.queryType({ fields: (t) => ({ work: t.int({ extensions: FOR_ANYONE, resolve: work }) }) });
  const app = createApp({
    database,
    schema: builder.toSchema(),
    queryEditor: false,
    stopping: new AbortController().signal,
    browserOrigins: [],
    auth: AUTH_SETTINGS,
  });
  app.get('/work', async (context) => context.json(await work()));
  app.post('/text', async (context) => context.text(await context.req.text()));

  let answer: Response | Promise<Response> | undefined;
  const listener = getRequestListener((incoming, env) => {
    // A request that never fully arrives doesn't get to the work.
    if (request.endsWith(HALF)) started.resolve(undefined);
    return (answer = app.fetch(incoming, env));
  });
  const server = createServer((incoming, outgoing) => {
    outgoing.on('close', () => {
      canceled.resolve(undefined);
    });
    void listener(incoming, outgoing);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const client = connect((server.address() as AddressInfo).port, '127.0.0.1');
    client.write(request);
    await started.promise;
    client.destroy();
    await canceled.promise;
    expect((await answer)?.status).toBe(500);
    // The work of a query goes on after its request was answered.
    if (error) {
      await vi.waitFor(() => {
        expect(log()).not.toBe('');
      });
    }
    return log();
  } finally {
    server.close();
  }
}

const HALF = '{"que';
const send = (path: string, body: string) =>
  `POST ${path} HTTP/1.1\r\nhost: localhost\r\ncontent-type: application/json\r\n` +
  `content-length: ${QUERY.length.toString()}\r\n\r\n${body}`;
const QUERY = '{"query":"{ work }"}';
const PLAIN = 'GET /work HTTP/1.1\r\nhost: localhost\r\n\r\n';

test.each([
  ['while a query runs', send('/graphql', QUERY)],
  ['before all of a query arrived', send('/graphql', HALF)],
  ['before all of a plain request arrived', send('/text', HALF)],
])('logs nothing when a client cancels %s', async (_, request) => {
  expect(await cancel(request)).toBe('');
});

test.each([
  ['a query', send('/graphql', QUERY)],
  ['a plain route', PLAIN],
])('still logs what goes wrong in %s that was canceled', async (_, request) => {
  expect(await cancel(request, new Error('The boulder rolled down'))).toContain('The boulder rolled down');
});
