import { sql } from 'drizzle-orm';
import { check, index, pgTable, text } from 'drizzle-orm/pg-core';
import { accounts } from '../accounts/accounts-tables.ts';
import { time } from '../database/columns.ts';

/** Reset links that no longer work are kept, so that they can say what happened. */
export const resetLinks = pgTable(
  'reset_link',
  {
    id: text().primaryKey(),
    /** The link has the token itself, which isn't stored anywhere. */
    tokenHash: text('token_hash').notNull().unique(),
    /** The account that gets a new password. */
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    createdAt: time('created_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    usedAt: time('used_at'),
    revokedAt: time('revoked_at'),
  },
  (table) => [
    index().on(table.accountId),
    check('reset_link_not_used_and_revoked', sql`${table.usedAt} is null or ${table.revokedAt} is null`),
  ],
);
