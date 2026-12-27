import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { ACCOUNT_LIMITS } from '@sisyphus/shared';
import { betterAuth } from 'better-auth/minimal';
import { bearer } from 'better-auth/plugins/bearer';
import type { Config } from '../config/config.ts';
import type { Database, Transaction } from '../database/database.ts';
import { describeError } from '../database/describe-error.ts';
import { accounts, addressAttempts, credentials, sessions, verifications } from './accounts-tables.ts';
import { ADDRESS_LIMIT } from './sign-in-limits.ts';

export type AuthSettings = Pick<Config, 'publicUrl' | 'authSecret' | 'trustedProxies'>;

const DAY = 24 * 60 * 60;
const COOKIE_PREFIX = 'sisyphus';

/** Tells the library where a request came from. Only our own code sets it. */
export const ADDRESSES_HEADER = 'x-sisyphus-addresses';

/**
 * Sets up Better Auth, which hashes passwords and keeps sessions. Only our own routes use it. Never
 * serve its `handler`, which would open every route of the library, including public sign-up.
 *
 * Pass a transaction to make what the library writes part of it.
 */
export function createAuth(
  database: Database | Transaction,
  { publicUrl, authSecret, trustedProxies }: AuthSettings,
) {
  return betterAuth({
    baseURL: publicUrl,
    secret: authSecret,
    database: drizzleAdapter(database, {
      provider: 'pg',
      schema: {
        user: accounts,
        session: sessions,
        account: credentials,
        verification: verifications,
        rateLimit: addressAttempts,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: ACCOUNT_LIMITS.password.min,
      // Our own rules check passwords first. The library counts an emoji such as 🪨 as 2 characters and
      // our rules count it as 1, so its limit has to be twice as high to never refuse what they allow.
      maxPasswordLength: 2 * ACCOUNT_LIMITS.password.max,
    },
    user: {
      additionalFields: {
        // `input: false` keeps people from choosing their own role.
        role: { type: ['admin', 'member'], input: false, defaultValue: 'member' },
      },
    },
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    databaseHooks: {
      session: {
        // The library knows the address for its limit, and would also keep it with the session.
        create: { before: (session) => Promise.resolve({ data: { ...session, ipAddress: null } }) },
      },
    },
    // Applies only to requests that go through `handler`. See `signIn`.
    rateLimit: {
      enabled: true,
      storage: 'database',
      customRules: { '/sign-in/email': ADDRESS_LIMIT },
    },
    advanced: {
      cookiePrefix: COOKIE_PREFIX,
      ipAddress: { ipAddressHeaders: [ADDRESSES_HEADER], trustedProxies },
    },
    // By default, `handler` logs a failed query with its values, and hides that it failed.
    onAPIError: { throw: true },
    // Accepts a token in the `Authorization` header, for the desktop app. Without `requireSignature`,
    // a token copied from the database would work.
    plugins: [bearer({ requireSignature: true })],
    telemetry: { enabled: false },
    logger: {
      level: 'error',
      // By default, it logs whole errors, and those of failed queries hold tokens and hashes.
      log: (_, message, ...details: unknown[]) => {
        console.error('Better Auth:', ...[message, ...details].map(describeError));
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

export interface SessionCookie {
  /** The whole `Set-Cookie` header, which keeps a browser signed in. */
  cookie: string;
  /** The signed token in it. */
  token: string;
}

/** Finds the session among the cookies that the library sets, if it's there. */
export function findSessionCookie(headers: Headers): SessionCookie | undefined {
  const pattern = new RegExp(`^(?:__Secure-)?${COOKIE_PREFIX}\\.session_token=([^;]+)`);
  for (const cookie of headers.getSetCookie()) {
    const token = pattern.exec(cookie)?.[1];
    if (token) return { cookie, token: decodeURIComponent(token) };
  }
  return undefined;
}

/** Like `findSessionCookie`, for when there has to be one. */
export function readSessionCookie(headers: Headers): SessionCookie {
  const found = findSessionCookie(headers);
  if (found) return found;
  throw new Error('The library did not create a session');
}
