import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth/minimal';
import type { Config } from '../config/config.ts';
import type { Database, Transaction } from '../database/database.ts';
import { describeError } from '../database/describe-error.ts';
import { accounts, credentials, sessions, verifications } from './accounts-tables.ts';

export type AuthSettings = Pick<Config, 'publicUrl' | 'authSecret'>;

const DAY = 24 * 60 * 60;

/**
 * Sets up Better Auth, which hashes passwords and keeps sessions. Only our own routes use it. Never
 * serve its `handler`, which would open every route of the library, including public sign-up.
 *
 * Pass a transaction to make what the library writes part of it.
 */
export function createAuth(
  database: Database | Transaction,
  { publicUrl, authSecret }: AuthSettings,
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
      },
    }),
    emailAndPassword: { enabled: true, minPasswordLength: 12, maxPasswordLength: 128 },
    user: {
      additionalFields: {
        // `input: false` keeps people from choosing their own role.
        role: { type: ['admin', 'member'], input: false, defaultValue: 'member' },
      },
    },
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    advanced: { cookiePrefix: 'sisyphus' },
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
