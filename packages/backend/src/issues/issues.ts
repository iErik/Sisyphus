import { and, count, eq, inArray } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAccount } from '../accounts/permissions.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { projects, statuses } from '../projects/projects-tables.ts';
import { visibleProjects } from '../projects/projects.ts';
import { parseIssueId } from './issue-id.ts';
import { issues } from './issues-tables.ts';

/** An issue, with what it needs to know about its project. */
export type Issue = typeof issues.$inferSelect & {
  /** What its ID starts with. */
  prefix: string;
  /** Nobody can change the issues of an archived project. */
  isArchived: boolean;
};

/** The issue with this ID, such as SIS-12, also in an archived project. */
export async function findIssue(
  database: Database | Transaction,
  asker: Account | undefined,
  id: string,
): Promise<Issue> {
  const visible = visibleProjects(asker);
  const parts = parseIssueId(id);
  const [found] = parts
    ? await database
        .select({ issue: issues, prefix: projects.prefix, archivedAt: projects.archivedAt })
        .from(issues)
        .innerJoin(projects, eq(projects.id, issues.projectId))
        .where(and(visible, eq(projects.prefix, parts.prefix), eq(issues.number, parts.number)))
    : [];
  if (found) return { ...found.issue, prefix: found.prefix, isArchived: found.archivedAt !== null };
  throw new ExpectedError('NOT_FOUND', 'There is no issue with this ID.');
}

/** Only admins and whoever created an issue may delete it. */
export function canDeleteIssue(asker: Account | undefined, issue: Issue): boolean {
  const { id, role } = requireAccount(asker);
  return !issue.isArchived && (role === 'admin' || issue.createdBy === id);
}

/** How many issues of each project still need work: those that are not started or active. */
export async function countOpenIssues(
  database: Database,
  asker: Account | undefined,
  projectIds: string[],
): Promise<number[]> {
  const counts = await database
    .select({ projectId: issues.projectId, open: count() })
    .from(issues)
    .innerJoin(projects, eq(projects.id, issues.projectId))
    .innerJoin(statuses, eq(statuses.id, issues.statusId))
    .where(
      and(
        visibleProjects(asker),
        inArray(issues.projectId, projectIds),
        inArray(statuses.category, ['not_started', 'active']),
      ),
    )
    .groupBy(issues.projectId);
  const byProject = new Map(counts.map(({ projectId, open }) => [projectId, open]));
  return projectIds.map((id) => byProject.get(id) ?? 0);
}
