import { Hono } from 'hono';
import { answerSignedIn, readBody } from '../accounts/auth-http.ts';
import { readAccountDetails } from '../accounts/accounts.ts';
import type { AuthSettings } from '../accounts/auth.ts';
import { readLinkToken } from '../accounts/link-tokens.ts';
import type { Database } from '../database/database.ts';
import { acceptInvite, findOpenInvite } from './invites.ts';

/** What someone with an invite link can do. The token comes in the body, because addresses end up in logs. */
export function invitesRoutes(database: Database, settings: AuthSettings): Hono {
  const routes = new Hono();
  routes.post('/auth/invite/check', async (context) => {
    await findOpenInvite(database, readLinkToken(await readBody(context)));
    return context.json({ open: true });
  });
  routes.post('/auth/invite/accept', async (context) => {
    const body = await readBody(context);
    const details = readAccountDetails(body);
    return answerSignedIn(context, await acceptInvite(database, settings, readLinkToken(body), details));
  });
  return routes;
}
