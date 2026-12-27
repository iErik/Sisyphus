import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { DESKTOP_ORIGINS } from '../origins/origins.ts';
import type { SignedIn } from './accounts.ts';
import type { ClientAddressSource } from './client-addresses.ts';

// What the routes under `/auth` share, whichever feature they belong to.

// Far more than a name, an email and a password need. Anyone can send requests here.
const MAX_BODY_BYTES = 16 * 1024;

/** The rules for every route under `/auth`. Add this before the routes themselves. */
export function authRules(): Hono {
  const routes = new Hono();
  routes.use('/auth/*', async (context, next) => {
    await next();
    // Answers can hold a token, and change as soon as someone signs in.
    context.header('cache-control', 'no-store');
  });
  routes.use('/auth/*', bodyLimit({ maxSize: MAX_BODY_BYTES }));
  return routes;
}

/** Where a request came from, to limit how often one address can try something. */
export function readAddressSource(context: Context): ClientAddressSource {
  return {
    connection: getConnInfo(context).remote.address,
    forwardedFor: context.req.header('x-forwarded-for'),
  };
}

/** Something that isn't JSON becomes `undefined`, and fails the check like any other wrong input. */
export function readBody(context: Context): Promise<unknown> {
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
export function updateCookies(context: Context, cookies: string[]): void {
  const { headers } = context.req.raw;
  if (headers.has('cookie') || !headers.has('authorization')) setCookies(context, cookies);
}

/**
 * Hands over the session: to a browser as a cookie, which its scripts can't read, and to the desktop
 * app as a token, because it can't use our cookies.
 */
export function answerSignedIn(context: Context, { account, cookie, token }: SignedIn): Response {
  setCookies(context, [cookie]);
  return context.json(isDesktopApp(context) ? { account, token } : { account });
}
