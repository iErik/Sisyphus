import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase } from '../database/database.ts';
import { startServer, type Server } from '../server.ts';
import { findFreePort } from '../testing/find-free-port.ts';
import { createSampleSchema } from '../testing/sample-schema.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { graphqlRoutes } from './graphql-routes.ts';

const { url } = useTestDatabase();
let server: Server;
let endpoint: string;
let activity: { opened: number; closed: number };

beforeEach(async () => {
  const port = await findFreePort();
  const sample = createSampleSchema();
  activity = sample.activity;
  server = await startServer(
    { databaseUrl: url, port, isDevelopment: false },
    { schema: sample.schema },
  );
  endpoint = `http://127.0.0.1:${port.toString()}/graphql`;
});

afterEach(() => server.close());

/** Subscribes over a real connection, and gives each piece that arrives and when. */
async function subscribe(signal?: AbortSignal) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({ query: 'subscription { pushes }' }),
    signal: signal ?? null,
  });
  expect(response.headers.get('content-type')).toContain('text/event-stream');
  if (!response.body) throw new Error('The response has no body');
  return response.body.pipeThrough(new TextDecoderStream()).getReader();
}

test('sends each event as it happens, and cleans up when the client disconnects', async () => {
  const client = new AbortController();
  const events = await subscribe(client.signal);

  const arrivals: number[] = [];
  let received = '';
  while (!received.includes('"pushes":3')) {
    const { value, done } = await events.read();
    if (done) throw new Error(`The stream ended early, after: ${received}`);
    received += value;
    arrivals.push(performance.now());
  }
  expect(received).toMatch(/"pushes":1.*"pushes":2.*"pushes":3/s);
  // Events are 100 ms apart, so they would arrive together only if something held them back.
  expect((arrivals.at(-1) ?? 0) - (arrivals[0] ?? 0)).toBeGreaterThan(150);
  expect(activity).toEqual({ opened: 1, closed: 0 });

  client.abort();
  await vi.waitFor(() => {
    expect(activity).toEqual({ opened: 1, closed: 1 });
  });
});

test("doesn't hold up a shutdown", async () => {
  const log = vi.spyOn(console, 'error');
  const events = await subscribe();
  await events.read();

  const start = performance.now();
  await server.close();
  expect(performance.now() - start).toBeLessThan(1000);
  await vi.waitFor(() => {
    expect(activity.closed).toBe(1);
  });
  expect(log).not.toHaveBeenCalled();
});

test('ends a subscription that was still being set up when the shutdown started', async () => {
  const database = openDatabase(url);
  const { schema } = createSampleSchema();
  const stopping = AbortSignal.abort();
  const routes = graphqlRoutes({ database, schema, queryEditor: false, stopping });
  const response = await routes.request('/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({ query: 'subscription { pushes }' }),
  });
  // This never finishes if the subscription stays open.
  await response.text();
  await database.$client.end();
});
