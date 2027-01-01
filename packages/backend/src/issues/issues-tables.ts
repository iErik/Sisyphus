import { bigint, foreignKey, index, integer, pgEnum, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { accounts } from '../accounts/accounts-tables.ts';
import { time } from '../database/columns.ts';
import { projects, statuses } from '../projects/projects-tables.ts';

/** From the lowest to the highest, so that the database can sort by it. */
export const priorities = pgEnum('priority', ['none', 'low', 'medium', 'high', 'urgent']);

const accountId = (name: string) => text(name).references(() => accounts.id, { onDelete: 'set null' });

export const issues = pgTable(
  'issue',
  {
    /** Only for the database. People know an issue by its project's prefix and its number. */
    id: text().primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    number: integer().notNull(),
    title: text().notNull(),
    /** Markdown, exactly as it was written. Empty if there is none. */
    description: text().notNull(),
    statusId: text('status_id').notNull(),
    /** The last not-started or active status it had, so reopening can put it back there. */
    lastOpenStatusId: text('last_open_status_id').references(() => statuses.id, { onDelete: 'set null' }),
    /** Plain text. Kept when reopened, so it shows again if the issue is canceled again. */
    cancellationReason: text('cancellation_reason'),
    priority: priorities().notNull(),
    assigneeId: accountId('assignee_id'),
    createdBy: accountId('created_by'),
    /** Goes up with every new description, so that nobody overwrites one that they never saw. */
    descriptionVersion: integer('description_version').notNull().default(1),
    descriptionChangedAt: time('description_changed_at').notNull(),
    descriptionChangedBy: accountId('description_changed_by'),
    /**
     * Where it comes among the issues of its status, the lowest first. The numbers have large gaps, so
     * that an issue can move between two others without changing them. Only whoever locked the project
     * may give out positions.
     */
    position: bigint({ mode: 'number' }).notNull(),
    createdAt: time('created_at').notNull(),
    updatedAt: time('updated_at').notNull(),
  },
  (table) => [
    unique().on(table.projectId, table.number),
    // Together, so that an issue can't have a status of another project.
    foreignKey({
      columns: [table.projectId, table.statusId],
      foreignColumns: [statuses.projectId, statuses.id],
    }),
    index().on(table.projectId, table.statusId, table.position),
    index().on(table.lastOpenStatusId),
  ],
);
