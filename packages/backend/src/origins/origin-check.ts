import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { DESKTOP_ORIGINS, isAllowedSource } from './origins.ts';

/** Refuses requests from unknown websites, and lets the desktop app read the answers it gets. */
export function originCheck(browserOrigins: string[]): Hono {
  const allowedOrigins = [...browserOrigins, ...DESKTOP_ORIGINS];
  const check = new Hono();
  check.use(async (context, next) => {
    const source = {
      method: context.req.method,
      origin: context.req.header('origin'),
      hasCookie: context.req.header('cookie') !== undefined,
    };
    if (isAllowedSource(source, allowedOrigins)) {
      await next();
      return;
    }
    const message =
      "Requests from this website aren't allowed. If it's your Sisyphus, check the server's PUBLIC_URL.";
    // Without `Vary`, a cache could give this answer to a website that is allowed.
    return context.json({ error: { code: 'UNKNOWN_ORIGIN', message } }, 403, { vary: 'Origin' });
  });
  // Browsers use the same address as the server, so only the desktop app needs these headers. It
  // signs in with a token, so they don't allow cookies.
  check.use(
    cors({
      origin: DESKTOP_ORIGINS,
      allowMethods: ['GET', 'POST'],
      allowHeaders: ['authorization', 'content-type'],
    }),
  );
  return check;
}
