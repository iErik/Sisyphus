import { isAPIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import type { Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import type { Account, Credentials, SignedIn } from './accounts.ts';
import { sessions } from './accounts-tables.ts';
import { findSessionCookie, readSessionCookie, type Auth } from './auth.ts';

export interface Session {
  account: Account;
  /** The `Set-Cookie` header with the new end date, when the session was just renewed. */
  renewedCookie: string | undefined;
}

/** Starts a session. A wrong email and a wrong password get the same answer, after the same work. */
export async function signIn(auth: Auth, credentials: Credentials): Promise<SignedIn> {
  try {
    const { headers, response } = await auth.api.signInEmail({
      body: credentials,
      returnHeaders: true,
    });
    return { account: toAccount(response.user), ...readSessionCookie(headers) };
  } catch (error) {
    if (!isUnauthorized(error)) throw error;
    throw new ExpectedError('WRONG_CREDENTIALS', 'The email or password is wrong.');
  }
}

/**
 * Finds out who sent a request, from the signed token in its cookie or `Authorization` header. Looks
 * in the database every time, so a session that was ended stops working at once.
 *
 * A session that was last renewed over a day ago gets another 30 days.
 */
export async function findSession(auth: Auth, headers: Headers): Promise<Session | undefined> {
  try {
    const found = await auth.api.getSession({ headers: onlySignIn(headers), returnHeaders: true });
    if (!found.response) return undefined;
    return {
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
