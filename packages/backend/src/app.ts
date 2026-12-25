import { Hono } from 'hono';
import { graphqlRoutes, type GraphqlOptions } from './graphql/graphql-routes.ts';
import { healthRoutes } from './health/health-routes.ts';

/** Every route of the server. */
export function createApp(options: GraphqlOptions): Hono {
  const app = new Hono();
  app.route('/', healthRoutes(options.database));
  app.route('/', graphqlRoutes(options));
  return app;
}
