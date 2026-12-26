import { sql } from 'drizzle-orm';
import { check, pgTable, text } from 'drizzle-orm/pg-core';
import { accounts, roles } from '../accounts/accounts-tables.ts';
import { time } from '../database/columns.ts';

const accountId = (name: string) => text(name).references(() => accounts.id, { onDelete: 'set null' });

/** Invites that no longer work are kept, so that their links can say what happened. */
export const invites = pgTable(
  'invite',
  {
    id: text().primaryKey(),
    /** The link has the token itself, which isn't stored anywhere. */
    tokenHash: text('token_hash').notNull().unique(),
    /** What the new account may do. */
    role: roles().notNull(),
    note: text(),
    createdBy: accountId('created_by'),
    createdAt: time('created_at').notNull(),
    expiresAt: time('expires_at').notNull(),
    /** The account that the invite created. */
    usedBy: accountId('used_by'),
    usedAt: time('used_at'),
    revokedAt: time('revoked_at'),
  },
  (table) => [
    check('invite_not_used_and_revoked', sql`${table.usedAt} is null or ${table.revokedAt} is null`),
  ],
);
