import { isAPIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { queryWithTimeLimit, type Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import type { Account, Credentials, SignedIn } from './accounts.ts';
import { accounts, credentials as passwords, roles, sessions } from './accounts-tables.ts';
import {
  askLibrary,
  findSessionCookie,
  readSessionCookie,
  SIGN_IN_PATH,
  type Auth,
  type AuthSettings,
} from './auth.ts';
import type { ClientAddressSource } from './client-addresses.ts';
import { deleteOldCounts, reserveFailure, tooManyAttempts } from './sign-in-limits.ts';

export interface Session {
  id: string;
  account: Account;
  /** The `Set-Cookie` header with the new end date, when the session was just renewed. */
  renewedCookie: string | undefined;
}

const signedInAnswer = z.object({
  token: z.string(),
  user: z.object({ id: z.string(), name: z.string(), email: z.string(), role: z.enum(roles.enumValues) }),
});

/**
 * Starts a session. A wrong email and a wrong password get the same answer, after the same work, and
 * count towards the same limits.
 */
export async function signIn(
  database: Database,
  auth: Auth,
  settings: AuthSettings,
  credentials: Credentials,
  addressSource: ClientAddressSource,
): Promise<SignedIn> {
  const takeBack = await reserveFailure(database, settings.authSecret, credentials.email);
  let isFailure = false;
  try {
    await deleteOldCounts(database);
    const [before] = await findPassword(database, credentials.email);
    const response = await askLibrary(auth, settings, SIGN_IN_PATH, addressSource, credentials);
    isFailure = response.status === 401;
    if (isFailure) throw wrongCredentials();
    if (response.status === 429) throw tooManyAttempts();
    if (!response.ok) throw new Error(`The library answered with ${response.status.toString()}`);
    const { user, token } = signedInAnswer.parse(await response.json());
    // A reset may have replaced the password since the library checked it. The lock waits for one that
    // isn't saved yet. A later one finds the new session, and ends it.
    const [after] = await findPassword(database, credentials.email).for('share', { of: passwords });
    if (after?.hash !== before?.hash) {
      isFailure = true;
      await database.delete(sessions).where(eq(sessions.token, token));
      // A reset also forgets failures, including the one that this attempt counted in advance. Taking it
      // back first keeps it from counting twice when it's still there.
      await takeBack();
      await reserveFailure(database, settings.authSecret, credentials.email);
      throw wrongCredentials();
    }
    return { account: user, ...readSessionCookie(response.headers) };
  } finally {
    if (!isFailure) await takeBack();
  }
}

function wrongCredentials(): ExpectedError {
  return new ExpectedError('WRONG_CREDENTIALS', 'Wrong email or password.');
}

function findPassword(database: Database, email: string) {
  return database
    .select({ hash: passwords.password })
    .from(passwords)
    .innerJoin(accounts, eq(accounts.id, passwords.userId))
    .where(eq(accounts.email, email));
}

/**
 * Finds out who sent a request, from the signed token in its cookie or `Authorization` header. Looks
 * in the database every time, so a session that was ended stops working at once.
 *
 * A session that was last renewed over a day ago gets another 30 days, unless `renew` is false.
 */
export async function findSession(
  auth: Auth,
  headers: Headers,
  { renew = true } = {},
): Promise<Session | undefined> {
  try {
    const found = await auth.api.getSession({
      headers: onlySignIn(headers),
      query: { disableRefresh: !renew },
      returnHeaders: true,
    });
    if (!found.response) return undefined;
    return {
      id: found.response.session.id,
      account: toAccount(found.response.user),
      renewedCookie: findSessionCookie(found.headers)?.cookie,
    };
  } catch (error) {
    // The session was ended while it was being renewed.
    if (isUnauthorized(error)) return undefined;
    throw error;
  }
}

/**
 * Tells which of these sessions are still open. Live updates wait for the answer, so it fails when
 * that takes too long.
 */
export async function findOpenSessions(
  database: Database,
  ids: readonly string[],
): Promise<Set<string>> {
  const open = await queryWithTimeLimit<{ id: string }>(
    database,
    'select id from session where id = any($1) and expires_at > now()',
    [ids],
  );
  return new Set(open.map(({ id }) => id));
}

/**
 * Ends the session of a request, if it has one. Gives the `Set-Cookie` headers that make a browser
 * forget it.
 */
export async function signOut(database: Database, auth: Auth, headers: Headers): Promise<string[]> {
  const signedIn = onlySignIn(headers);
  const current = await auth.api.getSession({ headers: signedIn, query: { disableRefresh: true } });
  const { headers: answer } = await auth.api.signOut({ headers: signedIn, returnHeaders: true });
  // The library reports success even when it couldn't delete the session.
  if (current && (await database.$count(sessions, eq(sessions.token, current.session.token))) > 0) {
    throw new Error('The library did not end the session');
  }
  return answer.getSetCookie();
}

/** Leaves out every header that the library has no need for. */
function onlySignIn(headers: Headers): Headers {
  const kept = ['cookie', 'authorization'].map((name) => [name, headers.get(name)] as const);
  return new Headers(kept.filter((entry): entry is [string, string] => entry[1] !== null));
}

/** Leaves out what clients have no use for, such as when the account was last changed. */
function toAccount({ id, name, email, role }: Account): Account {
  return { id, name, email, role };
}

function isUnauthorized(error: unknown): boolean {
  return isAPIError(error) && error.status === 'UNAUTHORIZED';
}
