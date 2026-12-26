import { Hono } from 'hono';
import { answerSignedIn, readBody } from '../accounts/accounts-routes.ts';
import { readAccountDetails } from '../accounts/accounts.ts';
import type { AuthSettings } from '../accounts/auth.ts';
import type { Database } from '../database/database.ts';
import { acceptInvite, checkInvite, readInviteToken } from './invites.ts';

/**
 * What someone with an invite link can do. The token comes in the body, because addresses end up in
 * logs. Add these after `accountsRoutes`, whose rules for everything under `/auth` apply here too.
 */
export function invitesRoutes(database: Database, settings: AuthSettings): Hono {
  const routes = new Hono();
  routes.post('/auth/invite/check', async (context) => {
    await checkInvite(database, readInviteToken(await readBody(context)));
    return context.json({ open: true });
  });
  routes.post('/auth/invite/accept', async (context) => {
    const body = await readBody(context);
    const details = readAccountDetails(body);
    return answerSignedIn(context, await acceptInvite(database, settings, readInviteToken(body), details));
  });
  return routes;
}
