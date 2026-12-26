import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';

const PAGE = 'index.html';

const securityHeaders = secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    baseUri: ["'none'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    objectSrc: ["'none'"],
  },
  referrerPolicy: 'same-origin',
  xFrameOptions: 'DENY',
  // Up to whoever sets up HTTPS, because it would also apply to their other subdomains.
  strictTransportSecurity: false,
});

/** Fails if the folder doesn't hold the built web UI. */
export function checkWebUi(folder: string): void {
  if (existsSync(join(folder, PAGE))) return;
  throw new Error(`WEB_UI_FOLDER has no built web UI: there is no ${PAGE} in ${folder}`);
}

/**
 * Serves the built web UI. The app decides what to show for an address, so every address gets the same
 * page, except those that belong to the API. `api` must already have all its routes.
 */
export function webUiRoutes(folder: string, api: Hono): Hono {
  const apiNames = new Set(api.routes.map(({ path }) => firstPart(path)).filter((name) => name !== '*'));
  const files = serveStatic({
    root: folder,
    onFound: (_, context) => {
      // Vite names these after their content, so a changed file always has another address.
      const isHashed = context.req.path.startsWith('/assets/');
      context.header('cache-control', isHashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
  const page = serveStatic({
    path: join(folder, PAGE),
    onFound: (_, context) => {
      // Browsers must ask for it every time, or they would miss updates.
      context.header('cache-control', 'no-cache');
      context.header('vary', 'Accept', { append: true });
    },
  });

  const routes = new Hono();
  routes.get('*', async (context, next) => {
    if (apiNames.has(firstPart(context.req.path))) return context.notFound();
    return securityHeaders(context, next);
  });
  routes.get('*', files);
  // Only for opening a page. A script or a missing image gets an error instead of a page.
  routes.get('*', (context, next) =>
    context.req.header('accept')?.includes('text/html') ? page(context, next) : next(),
  );
  return routes;
}

function firstPart(path: string): string {
  return path.split('/')[1] ?? '';
}
