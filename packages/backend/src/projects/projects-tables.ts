import { sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, text } from 'drizzle-orm/pg-core';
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
  'clay',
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
  },
  (table) => [index().on(table.projectId)],
);
