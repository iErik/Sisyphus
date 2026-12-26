import { isAPIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import type pg from 'pg';
import { z } from 'zod';
import type { Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import type { Account, Credentials, SignedIn } from './accounts.ts';
import { roles, sessions } from './accounts-tables.ts';
import {
  ADDRESSES_HEADER,
  findSessionCookie,
  readSessionCookie,
  type Auth,
  type AuthSettings,
} from './auth.ts';
import { listClientAddresses, type ClientAddressSource } from './client-addresses.ts';
import { deleteOldCounts, reserveFailure, tooManyAttempts } from './sign-in-limits.ts';

/** The longest that a check of open sessions waits for the database. */
const OPEN_SESSIONS_LIMIT_MS = 2000;

export interface Session {
  id: string;
  account: Account;
  /** The `Set-Cookie` header with the new end date, when the session was just renewed. */
  renewedCookie: string | undefined;
}

const signedInAnswer = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string(), role: z.enum(roles.enumValues) }),
});

/**
 * Starts a session. A wrong email and a wrong password get the same answer, after the same work, and
 * count towards the same limits.
 */
export async function signIn(
  database: Database,
  auth: Auth,
  { publicUrl, authSecret, trustedProxies }: AuthSettings,
  credentials: Credentials,
  addressSource: ClientAddressSource,
): Promise<SignedIn> {
  const takeBack = await reserveFailure(database, authSecret, credentials.email);
  let isFailure = false;
  try {
    await deleteOldCounts(database);
    // The library limits addresses only in its `handler`. This request is new, so it has nothing
    // from the client except these values.
    const response = await auth.handler(
      new Request(`${publicUrl}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [ADDRESSES_HEADER]: listClientAddresses(addressSource, trustedProxies),
        },
        body: JSON.stringify(credentials),
      }),
    );
    isFailure = response.status === 401;
    if (isFailure) throw new ExpectedError('WRONG_CREDENTIALS', 'The email or password is wrong.');
    if (response.status === 429) throw tooManyAttempts();
    if (!response.ok) throw new Error(`The library answered with ${response.status.toString()}`);
    const { user } = signedInAnswer.parse(await response.json());
    return { account: user, ...readSessionCookie(response.headers) };
  } finally {
    if (!isFailure) await takeBack();
  }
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
 * that takes too long, and closes the connection that it waited for.
 */
export async function findOpenSessions(
  database: Database,
  ids: readonly string[],
): Promise<Set<string>> {
  // The types leave out this option, which pg supports for single queries.
  const query: pg.QueryConfig & { query_timeout: number } = {
    text: 'select id from session where id = any($1) and expires_at > now()',
    values: [ids],
    query_timeout: OPEN_SESSIONS_LIMIT_MS,
  };
  const { rows } = await database.$client.query<{ id: string }>(query);
  return new Set(rows.map(({ id }) => id));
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
