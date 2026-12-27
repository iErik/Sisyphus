import { Hono } from 'hono';
import type { Database } from '../database/database.ts';
import {
  createFirstAccount,
  readAccountDetails,
  readCredentials,
  readSetup,
} from './accounts.ts';
import { answerSignedIn, readAddressSource, readBody, updateCookies } from './auth-http.ts';
import { createAuth, type AuthSettings } from './auth.ts';
import { findSession, signIn, signOut } from './sessions.ts';

export function accountsRoutes(database: Database, settings: AuthSettings): Hono {
  const auth = createAuth(database, settings);
  const routes = new Hono();
  routes.get('/auth/setup', async (context) => context.json(await readSetup(database, settings)));
  routes.post('/auth/setup', async (context) => {
    const details = readAccountDetails(await readBody(context));
    return answerSignedIn(context, await createFirstAccount(database, settings, details));
  });
  routes.post('/auth/sign-in', async (context) => {
    const credentials = readCredentials(await readBody(context));
    const source = readAddressSource(context);
    return answerSignedIn(context, await signIn(database, auth, settings, credentials, source));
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
