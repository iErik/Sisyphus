import { sql } from 'drizzle-orm';
import { check, index, pgTable, text } from 'drizzle-orm/pg-core';
import { accounts } from '../accounts/accounts-tables.ts';
import { time } from '../database/columns.ts';
import { invites } from '../invites/invites-tables.ts';
import { resetLinks } from '../reset-links/reset-links-tables.ts';

/**
 * The links that were emailed, or are being emailed right now. Each has at most one row, which keeps it
 * from being emailed twice. Never store the address that an invite goes to.
 */
export const linkEmails = pgTable(
  'link_email',
  {
    /** New for each try, so that an abandoned one can't change the one after it. */
    id: text().primaryKey(),
    inviteId: text('invite_id')
      .unique()
      .references(() => invites.id, { onDelete: 'cascade' }),
    resetLinkId: text('reset_link_id')
      .unique()
      .references(() => resetLinks.id, { onDelete: 'cascade' }),
    sentBy: text('sent_by').references(() => accounts.id, { onDelete: 'set null' }),
    startedAt: time('started_at').notNull(),
    /** Empty until the mail server has accepted the email. */
    sentAt: time('sent_at'),
  },
  (table) => [
    index().on(table.sentBy, table.startedAt),
    check('link_email_for_one_link', sql`num_nonnulls(${table.inviteId}, ${table.resetLinkId}) = 1`),
  ],
);
