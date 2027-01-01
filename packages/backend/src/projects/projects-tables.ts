import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, pgEnum, pgTable, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { time } from '../database/columns.ts';

export const projectColors = pgEnum('project_color', ['gray', 'blue', 'green', 'orange', 'pink', 'purple']);

// Colors are stored by hue, because the interface decides how each one looks.
export const statusColors = pgEnum('status_color', [
  'gray',
  'blue',
  'green',
  'yellow',
  'orange',
  'pink',
  'purple',
  'red',
]);

export const statusCategories = pgEnum('status_category', ['not_started', 'active', 'done', 'canceled']);

export const projects = pgTable(
  'project',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    description: text(),
    /** The color of its icon. */
    color: projectColors().notNull(),
    /** What its issue IDs start with, such as the "SIS" in SIS-12. Archived projects keep theirs. */
    prefix: text().notNull().unique(),
    /** The number of its newest issue, also if that was deleted, so that no number is used twice. */
    lastIssueNumber: integer('last_issue_number').notNull().default(0),
    createdAt: time('created_at').notNull(),
    archivedAt: time('archived_at'),
  },
  (table) => [check('project_prefix_is_valid', sql`${table.prefix} ~ '^[A-Z][A-Z0-9]{1,5}$'`)],
);

export const statuses = pgTable(
  'status',
  {
    id: text().primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    category: statusCategories().notNull(),
    color: statusColors().notNull(),
    /**
     * Where it comes among the project's statuses, the lowest first. Not unique, because swapping two
     * statuses would then fail halfway.
     */
    position: integer().notNull(),
    /** Where new issues start. Every project has one, which can have any name. */
    isBacklog: boolean('is_backlog').notNull().default(false),
    /** Goes up whenever the order of its issues changes, so that clients notice that between two parts. */
    orderVersion: integer('order_version').notNull().default(0),
  },
  // The ID is unique by itself. Issues refer to both, so that they can't have another project's status.
  (table) => [
    unique().on(table.projectId, table.id),
    uniqueIndex('status_backlog_unique').on(table.projectId).where(sql`${table.isBacklog}`),
  ],
);

export const projectLinks = pgTable(
  'project_link',
  {
    id: text().primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text(),
    url: text().notNull(),
    /** Where it comes among the project's links, the lowest first. */
    position: integer().notNull(),
  },
  (table) => [index('project_link_project_id_idx').on(table.projectId)],
);
