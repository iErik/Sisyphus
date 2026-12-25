import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase, type Database } from '../database/database.ts';
import { startInterruptibleProxy } from '../testing/interruptible-proxy.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { healthRoutes } from './health-routes.ts';

const { url } = useTestDatabase();
let proxy: Awaited<ReturnType<typeof startInterruptibleProxy>>;
let database: Database;

beforeAll(async () => {
  proxy = await startInterruptibleProxy(url);
  database = openDatabase(proxy.url);
});

afterAll(async () => {
  proxy.close();
  await database.$client.end();
});

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

async function getHealth() {
  const response = await healthRoutes(database).request('/health');
  return { status: response.status, body: (await response.json()) as unknown };
}

const healthy = { status: 200, body: { status: 'ok' } };
const unhealthy = { status: 503, body: { status: 'unavailable' } };

test('follows the database as it goes away and comes back', async () => {
  expect(await getHealth()).toEqual(healthy);
  proxy.setMode('refusing');
  expect(await getHealth()).toEqual(unhealthy);
  proxy.setMode('open');
  expect(await getHealth()).toEqual(healthy);
});

test('answers within a few seconds when the database hangs, then recovers', async () => {
  expect(await getHealth()).toEqual(healthy);
  proxy.setMode('hanging');

  const start = performance.now();
  // More checks than the pool has connections, so that a leaked one would show.
  const checks = await Promise.all(Array.from({ length: 12 }, getHealth));
  expect(performance.now() - start).toBeLessThan(6000);
  expect(checks).toEqual(checks.map(() => unhealthy));

  proxy.setMode('open');
  expect(await getHealth()).toEqual(healthy);
}, 15_000);
