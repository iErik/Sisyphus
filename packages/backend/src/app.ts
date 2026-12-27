import { Hono } from 'hono';
import { accountsRoutes } from './accounts/accounts-routes.ts';
import { authRules } from './accounts/auth-http.ts';
import { answerError, answerNotFound } from './error-answers.ts';
import { graphqlRoutes, type GraphqlOptions } from './graphql/graphql-routes.ts';
import { healthRoutes } from './health/health-routes.ts';
import { invitesRoutes } from './invites/invites-routes.ts';
import { originCheck } from './origins/origin-check.ts';
import { resetLinksRoutes } from './reset-links/reset-links-routes.ts';
import { webUiRoutes } from './web-ui/web-ui-routes.ts';

export interface AppOptions extends GraphqlOptions {
  /** The built web UI, if this server serves it. */
  webUiFolder?: string | undefined;
  /** The addresses where people open Sisyphus in a browser. */
  browserOrigins: string[];
}

/** Every route of the server. */
export function createApp(options: AppOptions): Hono {
  const app = new Hono();
  app.onError(answerError);
  app.notFound(answerNotFound);
  // It comes first, so that it covers every route.
  app.route('/', originCheck(options.browserOrigins));
  app.route('/', healthRoutes(options.database));
  app.route('/', authRules());
  app.route('/', accountsRoutes(options.database, options.auth));
  app.route('/', invitesRoutes(options.database, options.auth));
  app.route('/', resetLinksRoutes(options.database, options.auth));
  app.route('/', graphqlRoutes(options));
  if (options.webUiFolder) {
    // It comes last, because it has to know the paths of every other route.
    const apiPaths = app.routes.map(({ path }) => path);
    app.route('/', webUiRoutes(options.webUiFolder, apiPaths));
  }
  return app;
}
