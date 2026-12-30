import { randomUUID } from 'node:crypto';
import { ISSUE_PREFIX_LIMITS, PROJECT_LIMITS, projectDetails, type ProjectDetails } from '@sisyphus/shared';
import { eq } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { readInput } from '../read-input.ts';
import { projects, statuses } from './projects-tables.ts';
import type { Project, Status } from './projects.ts';

export const PROJECT_RULES = {
  name: `The name must have 1 to ${PROJECT_LIMITS.name.max.toString()} characters, on one line.`,
  description: `The description must have at most ${PROJECT_LIMITS.description.max.toString()} characters.`,
  prefix:
    `The issue prefix must have ${ISSUE_PREFIX_LIMITS.min.toString()} to ` +
    `${ISSUE_PREFIX_LIMITS.max.toString()} letters or numbers, starting with a letter.`,
};

/** What every project starts with, in the order of the board. The first one is its Backlog. */
const FIRST_STATUSES: Pick<Status, 'name' | 'category' | 'color'>[] = [
  { name: 'Backlog', category: 'not_started', color: 'gray' },
  { name: 'To do', category: 'not_started', color: 'blue' },
  { name: 'In progress', category: 'active', color: 'yellow' },
  { name: 'In review', category: 'active', color: 'purple' },
  { name: 'Done', category: 'done', color: 'green' },
  { name: 'Canceled', category: 'canceled', color: 'red' },
];

/** Creates a project with its first statuses. */
export async function createProject(
  database: Database,
  asker: Account | undefined,
  { color, ...details }: ProjectDetails & Pick<Project, 'color'>,
): Promise<Project> {
  requireAdmin(asker);
  const { name, description, prefix } = readInput(projectDetails, PROJECT_RULES, details);
  return database.transaction(async (transaction) => {
    const [project] = await transaction
      .insert(projects)
      .values({
        id: randomUUID(),
        name,
        description: description || null,
        color,
        prefix,
        createdAt: new Date(),
      })
      // If someone else is creating a project with this prefix, it waits to see whether that works.
      .onConflictDoNothing({ target: projects.prefix })
      .returning();
    if (!project) throw await prefixInUse(transaction, prefix);
    await transaction.insert(statuses).values(
      FIRST_STATUSES.map((status, position) => ({
        ...status,
        id: randomUUID(),
        projectId: project.id,
        position,
        isBacklog: position === 0,
      })),
    );
    return project;
  });
}

/**
 * Names the project that has the prefix, which archived ones keep. Doesn't go through
 * `visibleProjects`, because only admins can create projects and change their prefix.
 */
export async function prefixInUse(
  database: Database | Transaction,
  prefix: string,
): Promise<ExpectedError> {
  const [holder] = await database.select().from(projects).where(eq(projects.prefix, prefix));
  const name = holder?.name ?? 'Another project';
  return new ExpectedError(
    'PREFIX_IN_USE',
    `${name}${holder?.archivedAt ? ', an archived project,' : ''} uses this prefix. Choose another one.`,
  );
}
