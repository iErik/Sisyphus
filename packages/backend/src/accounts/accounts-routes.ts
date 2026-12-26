import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Database } from '../database/database.ts';
import { DESKTOP_ORIGINS } from '../origins/origins.ts';
import {
  createFirstAccount,
  isSetupNeeded,
  readAccountDetails,
  readCredentials,
  type SignedIn,
} from './accounts.ts';
import { createAuth, type AuthSettings } from './auth.ts';
import { findSession, signIn, signOut } from './sessions.ts';

// Far more than a name, an email and a password need. Anyone can send requests here.
const MAX_BODY_BYTES = 16 * 1024;

export function accountsRoutes(database: Database, settings: AuthSettings): Hono {
  const auth = createAuth(database, settings);
  const routes = new Hono();
  routes.use('/auth/*', async (context, next) => {
    await next();
    // Answers can hold a token, and change as soon as someone signs in.
    context.header('cache-control', 'no-store');
  });
  routes.use('/auth/*', bodyLimit({ maxSize: MAX_BODY_BYTES }));
  routes.get('/auth/setup', async (context) => {
    // Whoever sets up the server checks its public address. After that, it's nobody else's business.
    const needed = await isSetupNeeded(database);
    return context.json(needed ? { needed, publicUrl: settings.publicUrl } : { needed });
  });
  routes.post('/auth/setup', async (context) => {
    const details = readAccountDetails(await readBody(context));
    return answerSignedIn(context, await createFirstAccount(database, settings, details));
  });
  routes.post('/auth/sign-in', async (context) => {
    const credentials = readCredentials(await readBody(context));
    const addressSource = {
      connection: getConnInfo(context).remote.address,
      forwardedFor: context.req.header('x-forwarded-for'),
    };
    return answerSignedIn(context, await signIn(database, auth, settings, credentials, addressSource));
  });
  // Both of these answer someone who isn't signed in with `{ account: null }`, because that's a
  // normal answer to "who am I" and not a failure.
  routes.get('/auth/session', async (context) => {
    const session = await findSession(auth, context.req.raw.headers);
    if (session?.renewedCookie) updateCookies(context, [session.renewedCookie]);
    return context.json({ account: session?.account ?? null });
  });
  routes.post('/auth/sign-out', async (context) => {
    updateCookies(context, await signOut(database, auth, context.req.raw.headers));
    return context.json({ account: null });
  });
  return routes;
}

/** Something that isn't JSON becomes `undefined`, and fails the check like any other wrong input. */
function readBody(context: Context): Promise<unknown> {
  return context.req.json().catch(() => undefined);
}

function isDesktopApp(context: Context): boolean {
  return DESKTOP_ORIGINS.includes(context.req.header('origin') ?? '');
}

/** Sets cookies in a browser. The desktop app has a token instead. */
function setCookies(context: Context, cookies: string[]): void {
  if (isDesktopApp(context)) return;
  for (const cookie of cookies) context.header('set-cookie', cookie, { append: true });
}

/** Changes the cookies of someone who has them. A request with only a token has none to change. */
function updateCookies(context: Context, cookies: string[]): void {
  const { headers } = context.req.raw;
  if (headers.has('cookie') || !headers.has('authorization')) setCookies(context, cookies);
}

/**
 * Hands over the session: to a browser as a cookie, which its scripts can't read, and to the desktop
 * app as a token, because it can't use our cookies.
 */
function answerSignedIn(context: Context, { account, cookie, token }: SignedIn): Response {
  setCookies(context, [cookie]);
  return context.json(isDesktopApp(context) ? { account, token } : { account });
}
