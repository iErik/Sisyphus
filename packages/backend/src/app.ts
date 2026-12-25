import { Hono } from 'hono';
import type { Database } from './database/database.ts';
import { healthRoutes } from './health/health-routes.ts';

/** Every route of the server. */
export function createApp(database: Database): Hono {
  const app = new Hono();
  app.route('/', healthRoutes(database));
  return app;
}
