import { isIssuePrefix } from '@sisyphus/shared';
import { and, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAccount } from '../accounts/permissions.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { projectLinks, projects, statuses } from './projects-tables.ts';

export type Project = typeof projects.$inferSelect;
export type ProjectLink = typeof projectLinks.$inferSelect;
export type Status = typeof statuses.$inferSelect;

/**
 * The condition for the projects that an account may see. For now that's every project, and
 * `undefined` leaves none out. Everything that reads projects, or what's in them, has to use it.
 */
export function visibleProjects(asker: Account | undefined): SQL | undefined {
  requireAccount(asker);
  return undefined;
}

/** The projects by name, without the archived ones unless they're asked for. */
export async function listProjects(
  database: Database,
  asker: Account | undefined,
  { includeArchived = false } = {},
): Promise<Project[]> {
  return database
    .select()
    .from(projects)
    .where(and(visibleProjects(asker), includeArchived ? undefined : isNull(projects.archivedAt)))
    // Sorts the same way on every server, whatever language its database is set to.
    .orderBy(sql`${projects.name} collate "und-x-icu"`, sql`${projects.prefix} collate "C"`);
}

/** The project with this prefix, in capitals or not, also when it's archived. */
export async function findProject(
  database: Database,
  asker: Account | undefined,
  prefix: string,
): Promise<Project> {
  const visible = visibleProjects(asker);
  // PostgreSQL can't look for some texts, such as one with a null character.
  const [project] = isIssuePrefix(prefix)
    ? await database
        .select()
        .from(projects)
        .where(and(visible, eq(projects.prefix, prefix.toUpperCase())))
    : [];
  if (project) return project;
  throw projectNotFound();
}

/** Also for a project that the account may not see, so that nobody learns that it exists. */
export const projectNotFound = () =>
  new ExpectedError('NOT_FOUND', 'There is no project with this prefix.');

/** These projects, in any order. Leaves out those that the account may not see. */
export async function loadProjects(
  database: Database,
  asker: Account | undefined,
  ids: string[],
): Promise<Project[]> {
  return database
    .select()
    .from(projects)
    .where(and(visibleProjects(asker), inArray(projects.id, ids)));
}

/** These statuses, in any order. Leaves out those of projects that the account may not see. */
export async function loadStatuses(
  database: Database | Transaction,
  asker: Account | undefined,
  ids: string[],
): Promise<Status[]> {
  const visible = database.select({ id: projects.id }).from(projects).where(visibleProjects(asker));
  return database
    .select()
    .from(statuses)
    .where(and(inArray(statuses.id, ids), inArray(statuses.projectId, visible)));
}

/** The status with this ID, of any project, also an archived one. */
export async function findAnyStatus(
  database: Database | Transaction,
  asker: Account | undefined,
  id: string,
): Promise<Status> {
  // PostgreSQL can't look for a text with a null character.
  const [status] = await loadStatuses(database, asker, id.includes('\0') ? [] : [id]);
  if (status) return status;
  throw new ExpectedError('NOT_FOUND', 'There is no status with this ID.');
}

/** The statuses of all these projects together, each project's in its own order. */
export async function listStatuses(
  database: Database | Transaction,
  asker: Account | undefined,
  projectIds: string[],
): Promise<Status[]> {
  const visible = database.select({ id: projects.id }).from(projects).where(visibleProjects(asker));
  return database
    .select()
    .from(statuses)
    .where(and(inArray(statuses.projectId, projectIds), inArray(statuses.projectId, visible)))
    .orderBy(statuses.position, statuses.id);
}

/** The links of all these projects together, each project's in its own order. */
export function listProjectLinks(database: Database | Transaction, asker: Account | undefined, projectIds: string[]): Promise<ProjectLink[]> {
  const visible = database.select({ id: projects.id }).from(projects).where(visibleProjects(asker));
  return database.select().from(projectLinks).where(and(inArray(projectLinks.projectId, projectIds), inArray(projectLinks.projectId, visible))).orderBy(projectLinks.position, projectLinks.id);
}

/** The link with this ID, of any project, also an archived one. */
export async function findProjectLink(database: Database | Transaction, asker: Account | undefined, id: string): Promise<ProjectLink> {
  const visible = database.select({ id: projects.id }).from(projects).where(visibleProjects(asker));
  const [link] = id.includes('\0') ? [] : await database.select().from(projectLinks).where(and(eq(projectLinks.id, id), inArray(projectLinks.projectId, visible)));
  if (link) return link;
  throw new ExpectedError('NOT_FOUND', 'This link is no longer there. Someone else may have removed it.');
}
