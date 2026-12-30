import { projectChanges } from '@sisyphus/shared';
import { and, eq, inArray, ne } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import type { Database, Transaction } from '../database/database.ts';
import { isDuplicate } from '../database/is-duplicate.ts';
import { ExpectedError } from '../errors.ts';
import { issues } from '../issues/issues-tables.ts';
import { prefixInUse, PROJECT_RULES } from '../projects/create-project.ts';
import { projects } from '../projects/projects-tables.ts';
import { visibleProjects, type Project } from '../projects/projects.ts';
import { readInput } from '../read-input.ts';

/** What to change. Whatever is missing stays as it is. */
export interface NewDetails {
  name?: string | null | undefined;
  /** An empty one removes it. */
  description?: string | null | undefined;
  color?: Project['color'] | null | undefined;
  prefix?: string | null | undefined;
}

/** Changes a project, and saves either everything or nothing. */
export async function changeProject(
  database: Database,
  asker: Account | undefined,
  id: string,
  { name, description, color, prefix }: NewDetails,
): Promise<Project> {
  requireAdmin(asker);
  const texts = readInput(projectChanges, PROJECT_RULES, {
    name: name ?? undefined,
    description: description ?? undefined,
    prefix: prefix ?? undefined,
  });
  try {
    return await database.transaction(async (transaction) => {
      const project = await lockSettings(transaction, asker, id);
      const changes: Partial<Project> = {};
      if (texts.name !== undefined && texts.name !== project.name) changes.name = texts.name;
      if (texts.description !== undefined && (texts.description || null) !== project.description) {
        changes.description = texts.description || null;
      }
      if (color != null && color !== project.color) changes.color = color;
      // The same prefix again is never a problem, so that trying again after a lost answer works.
      if (texts.prefix !== undefined && texts.prefix !== project.prefix) {
        await requireFreePrefix(transaction, project, texts.prefix);
        changes.prefix = texts.prefix;
      }
      if (Object.keys(changes).length === 0) return project;
      await transaction.update(projects).set(changes).where(eq(projects.id, project.id));
      return { ...project, ...changes };
    });
  } catch (error) {
    // Another project got the prefix at the same moment.
    throw texts.prefix !== undefined && isDuplicate(error) ? await prefixInUse(database, texts.prefix) : error;
  }
}

/** Hides a project from the lists, and refuses changes to it. Nobody can create an issue meanwhile. */
export const archiveProject = (database: Database, asker: Account | undefined, id: string) =>
  setArchived(database, asker, id, true);

/** Undoes `archiveProject`. */
export const restoreProject = (database: Database, asker: Account | undefined, id: string) =>
  setArchived(database, asker, id, false);

/** Does nothing if it's already so, so that trying again after a lost answer works. */
async function setArchived(
  database: Database,
  asker: Account | undefined,
  id: string,
  isArchived: boolean,
): Promise<Project> {
  requireAdmin(asker);
  return database.transaction(async (transaction) => {
    const project = await lockById(transaction, asker, id);
    if ((project.archivedAt !== null) === isArchived) return project;
    const archivedAt = isArchived ? new Date() : null;
    await transaction.update(projects).set({ archivedAt }).where(eq(projects.id, project.id));
    return { ...project, archivedAt };
  });
}

/** Which of these projects have issues. */
export async function findProjectsWithIssues(
  database: Database,
  asker: Account | undefined,
  projectIds: string[],
): Promise<boolean[]> {
  const found = await database
    .selectDistinct({ id: issues.projectId })
    .from(issues)
    .innerJoin(projects, eq(projects.id, issues.projectId))
    .where(and(visibleProjects(asker), inArray(issues.projectId, projectIds)));
  const ids = new Set(found.map(({ id }) => id));
  return projectIds.map((id) => ids.has(id));
}

/** Gives a project whose settings are about to change, and refuses an archived one. */
export async function lockSettings(
  transaction: Transaction,
  asker: Account | undefined,
  id: string,
): Promise<Project> {
  const project = await lockById(transaction, asker, id);
  if (!project.archivedAt) return project;
  throw new ExpectedError('PROJECT_ARCHIVED', "This project is archived, so its settings can't change.");
}

/**
 * Gives a project, also an archived one. It locks the same row as `lockProject`, so nobody can create
 * an issue until the transaction ends.
 */
async function lockById(
  transaction: Transaction,
  asker: Account | undefined,
  id: string,
): Promise<Project> {
  // PostgreSQL can't look for a text with a null character.
  const [project] = id.includes('\0')
    ? []
    : await transaction
        .select()
        .from(projects)
        .where(and(visibleProjects(asker), eq(projects.id, id)))
        .for('no key update');
  if (!project) throw new ExpectedError('NOT_FOUND', 'There is no project with this ID.');
  return project;
}

async function requireFreePrefix(transaction: Transaction, { id }: Project, prefix: string): Promise<void> {
  const [issue] = await transaction.select({ id: issues.id }).from(issues).where(eq(issues.projectId, id)).limit(1);
  if (issue) {
    throw new ExpectedError('PREFIX_LOCKED', "The prefix can't change, because this project has issues that use it.");
  }
  const others = and(eq(projects.prefix, prefix), ne(projects.id, id));
  if ((await transaction.$count(projects, others)) > 0) throw await prefixInUse(transaction, prefix);
}
