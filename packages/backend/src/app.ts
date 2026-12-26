import { Hono } from 'hono';
import { accountsRoutes } from './accounts/accounts-routes.ts';
import type { AuthSettings } from './accounts/auth.ts';
import { answerError, answerNotFound } from './error-answers.ts';
import { graphqlRoutes, type GraphqlOptions } from './graphql/graphql-routes.ts';
import { healthRoutes } from './health/health-routes.ts';
import { originCheck } from './origins/origin-check.ts';
import { webUiRoutes } from './web-ui/web-ui-routes.ts';

export interface AppOptions extends GraphqlOptions {
  /** The addresses where people open Sisyphus in a browser. */
  browserOrigins: string[];
  /** The built web UI, if this server serves it. */
  webUiFolder?: string | undefined;
  auth: AuthSettings;
}

/** Every route of the server. */
export function createApp(options: AppOptions): Hono {
  const app = new Hono();
  app.onError(answerError);
  app.notFound(answerNotFound);
  // It comes first, so that it covers every route.
  app.route('/', originCheck(options.browserOrigins));
  app.route('/', healthRoutes(options.database));
  app.route('/', accountsRoutes(options.database, options.auth));
  app.route('/', graphqlRoutes(options));
  // It comes last, because it has to know every other route.
  if (options.webUiFolder) app.route('/', webUiRoutes(options.webUiFolder, app));
  return app;
}
