import { sql } from 'drizzle-orm';
import { bigint, boolean, check, index, integer, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

// Better Auth reads and writes these tables, except the last one. It finds a column by its name here
// in the code, so those names are the library's. The names in the database are ours. It refuses to
// run without the parts that we don't use.

export const roles = pgEnum('role', ['admin', 'member']);

const time = (name: string) => timestamp(name, { withTimezone: true });
const accountId = () =>
  text('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' });

export const accounts = pgTable(
  'account',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean('email_verified').notNull(),
    image: text(),
    role: roles().notNull().default('member'),
    createdAt: time('created_at').notNull(),
    updatedAt: time('updated_at').notNull(),
  },
  // With this, two emails that differ only in capitals can't both exist.
  (table) => [check('account_email_is_lowercase', sql`${table.email} = lower(${table.email})`)],
);

export const sessions = pgTable(
  'session',
  {
    id: text().primaryKey(),
    /** Useless by itself: people hold it signed with `AUTH_SECRET`. */
    token: text().notNull().unique(),
    userId: accountId(),
    expiresAt: time('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: time('created_at').notNull(),
    updatedAt: time('updated_at').notNull(),
  },
  (table) => [index().on(table.userId)],
);

/** How someone signs in. The library allows for several ways, and we only use passwords. */
export const credentials = pgTable(
  'credential',
  {
    id: text().primaryKey(),
    userId: accountId(),
    providerId: text('provider_id').notNull(),
    accountId: text('provider_account_id').notNull(),
    /** A hash, never the password itself. */
    password: text(),
    // For signing in with another service, which we don't offer.
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: time('access_token_expires_at'),
    refreshTokenExpiresAt: time('refresh_token_expires_at'),
    scope: text(),
    createdAt: time('created_at').notNull(),
    updatedAt: time('updated_at').notNull(),
  },
  (table) => [index().on(table.userId)],
);

/** For links that the library sends by email, which we don't use. */
export const verifications = pgTable('verification', {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: time('expires_at').notNull(),
  createdAt: time('created_at').notNull(),
  updatedAt: time('updated_at').notNull(),
});

/** Recent tries to sign in from each client address. */
export const addressAttempts = pgTable('address_attempt', {
  id: text().primaryKey(),
  /** The address, or the network for IPv6, followed by the library's path for signing in. */
  key: text().notNull().unique(),
  count: integer().notNull(),
  /** In milliseconds since 1970. */
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

/** Recent failures to sign in with each email, whether or not it has an account. */
export const failedSignIns = pgTable('failed_sign_in', {
  /** Made from the email with `AUTH_SECRET`, because people also type emails that aren't ours to keep. */
  emailHash: text('email_hash').primaryKey(),
  count: integer().notNull(),
  startedAt: time('started_at').notNull(),
});
