import { Hono, type Context } from 'hono';
import { readNewPassword } from '../accounts/accounts.ts';
import { readAddressSource, readBody } from '../accounts/auth-http.ts';
import { createAuth, type AuthSettings } from '../accounts/auth.ts';
import { readLinkToken } from '../accounts/link-tokens.ts';
import type { Database } from '../database/database.ts';
import { countResetAttempt, findOpenResetLink, useResetLink } from './reset-links.ts';

/** What someone with a reset link can do. The token comes in the body, because addresses end up in logs. */
export function resetLinksRoutes(database: Database, settings: AuthSettings): Hono {
  const auth = createAuth(database, settings);
  const routes = new Hono();
  routes.use('/auth/reset-link/*', async (context: Context, next) => {
    await countResetAttempt(database, auth, settings, readAddressSource(context));
    await next();
  });
  routes.post('/auth/reset-link/check', async (context) => {
    const token = readLinkToken(await readBody(context));
    const { email } = await findOpenResetLink(database, token);
    return context.json({ account: { email } });
  });
  routes.post('/auth/reset-link/use', async (context) => {
    const body = await readBody(context);
    await useResetLink(database, settings, readLinkToken(body), readNewPassword(body));
    return context.json({ changed: true });
  });
  return routes;
}
