import { Hono, type Context } from 'hono';
import type { Database } from '../database/database.ts';
import { DESKTOP_ORIGINS } from '../origins/origins.ts';
import { createFirstAccount, isSetupNeeded, readAccountDetails, type SignedIn } from './accounts.ts';
import type { AuthSettings } from './auth.ts';

export function accountsRoutes(database: Database, settings: AuthSettings): Hono {
  const routes = new Hono();
  routes.use('/auth/*', async (context, next) => {
    await next();
    // Answers can hold a token, and change as soon as someone signs in.
    context.header('cache-control', 'no-store');
  });
  routes.get('/auth/setup', async (context) =>
    context.json({ needed: await isSetupNeeded(database) }),
  );
  routes.post('/auth/setup', async (context) => {
    // Something that isn't JSON fails the check like any other wrong input.
    const input: unknown = await context.req.json().catch(() => undefined);
    const details = readAccountDetails(input);
    return answerSignedIn(context, await createFirstAccount(database, settings, details));
  });
  return routes;
}

/**
 * Hands over the session: to a browser as a cookie, which its scripts can't read, and to the desktop
 * app as a token, because it can't use our cookies.
 */
function answerSignedIn(context: Context, { account, cookie }: SignedIn): Response {
  if (DESKTOP_ORIGINS.includes(context.req.header('origin') ?? '')) {
    const token = cookie.slice(cookie.indexOf('=') + 1, cookie.indexOf(';'));
    return context.json({ account, token: decodeURIComponent(token) });
  }
  context.header('set-cookie', cookie);
  return context.json({ account });
}
