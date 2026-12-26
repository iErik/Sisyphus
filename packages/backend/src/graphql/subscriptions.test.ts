import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { startServer, type Server } from '../server.ts';
import { ADA, browserHeaders } from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { findFreePort } from '../testing/find-free-port.ts';
import { readStream } from '../testing/read-stream.ts';
import { createSampleSchema } from '../testing/sample-schema.ts';
import { useTestDatabase } from '../testing/test-database.ts';

const { url } = useTestDatabase();
let server: Server;
let endpoint: string;
let activity: { opened: number; closed: number };
let newsListeners: Set<unknown>;

beforeEach(async () => {
  const port = await findFreePort();
  const sample = createSampleSchema();
  ({ activity, newsListeners } = sample);
  server = await startServer(
    { databaseUrl: url, port, ...AUTH_SETTINGS, isDevelopment: false },
    { schema: sample.schema },
  );
  endpoint = `http://127.0.0.1:${port.toString()}/graphql`;
});

afterEach(() => server.close());

/** Subscribes over a real connection, and gives each piece as it arrives. */
async function subscribe(signal = new AbortController().signal) {
  const headers = { accept: 'text/event-stream' };
  const response = await fetch(`${endpoint}?query=subscription{pushes}`, { headers, signal });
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

// A shutdown only ends event streams, so another format would hold it up.
test.each(['multipart/mixed', 'application/json'])('offers no live updates as %s', async (accept) => {
  const response = await fetch(`${endpoint}?query=subscription{pushes}`, { headers: { accept } });
  expect(response.status).toBe(406);
  expect(activity.opened).toBe(0);
});

test("doesn't ask people to sign in again when the server stops", async () => {
  const setup = await fetch(new URL('/auth/setup', endpoint), {
    method: 'POST',
    headers: { origin: AUTH_SETTINGS.publicUrl },
    body: JSON.stringify(ADA),
  });
  const headers = { ...browserHeaders(setup), accept: 'text/event-stream' };
  const open = async (field: string) =>
    readStream(await fetch(`${endpoint}?query=subscription{${field}}`, { headers }));
  const streams = [await open('pushesForAccounts'), await open('news')];
  await vi.waitFor(() => {
    expect(activity.opened).toBe(1);
    expect(newsListeners.size).toBe(1);
  });

  const start = performance.now();
  await server.close();
  expect(performance.now() - start).toBeLessThan(1000);
  await vi.waitFor(() => {
    expect(activity.closed).toBe(1);
    expect(newsListeners.size).toBe(0);
  });
  for (const stream of streams) {
    await stream.ended;
    expect(stream.text()).not.toMatch(/errors|complete/);
  }
});
