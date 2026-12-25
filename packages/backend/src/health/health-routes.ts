import { Hono } from 'hono';
import type { Database } from '../database/database.ts';
import { isHealthy } from './health.ts';

export function healthRoutes(database: Database): Hono {
  const routes = new Hono();
  routes.get('/health', async (context) =>
    (await isHealthy(database))
      ? context.json({ status: 'ok' })
      : context.json({ status: 'unavailable' }, 503),
  );
  return routes;
}
