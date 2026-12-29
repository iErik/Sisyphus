import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { getRequestListener } from '@hono/node-server';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import { openDatabase } from './database/database.ts';
import { FOR_ANYONE } from './graphql/access.ts';
import { createBuilder } from './graphql/builder.ts';
import { captureLog } from './testing/accounts-app.ts';
import { AUTH_SETTINGS } from './testing/auth-settings.ts';

// Never connects, because nothing here needs the database.
const database = openDatabase('postgres://nobody@127.0.0.1:1/nothing');
afterAll(() => database.$client.end());
beforeEach(() => {
  vi.restoreAllMocks();
});

interface SampleRequest {
  text: string;
  /** Whether the end of its body never arrives, so that the server can't start the work. */
  isCutOff?: boolean;
}

/**
 * Sends a request over a real connection, and closes it once the server works on it. Only then the work
 * ends, with an error if one is given. Gives everything that the server logged.
 */
async function cancel({ text, isCutOff }: SampleRequest, error?: Error): Promise<string> {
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
    if (isCutOff) started.resolve(undefined);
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
    client.write(text);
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

const post = (path: string, body: string, length = body.length) =>
  `POST ${path} HTTP/1.1\r\nhost: localhost\r\ncontent-type: application/json\r\n` +
  `content-length: ${length.toString()}\r\n\r\n${body}`;
const QUERY: SampleRequest = { text: post('/graphql', '{"query":"{ work }"}') };
const PLAIN: SampleRequest = { text: 'GET /work HTTP/1.1\r\nhost: localhost\r\n\r\n' };

test.each([
  ['while a query runs', QUERY],
  ['before all of a query arrived', { text: post('/graphql', '{"que', 20), isCutOff: true }],
  ['before all of a plain request arrived', { text: post('/text', 'Push', 20), isCutOff: true }],
])('logs nothing when a client cancels %s', async (_, request) => {
  expect(await cancel(request)).toBe('');
});

test.each([
  ['a query', QUERY],
  ['a plain route', PLAIN],
])('still logs what goes wrong in %s that was canceled', async (_, request) => {
  expect(await cancel(request, new Error('The boulder rolled down'))).toContain('The boulder rolled down');
});
