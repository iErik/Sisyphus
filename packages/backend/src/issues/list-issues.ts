import { and, asc, count, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import type { Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { projects, statuses } from '../projects/projects-tables.ts';
import { visibleProjects } from '../projects/projects.ts';
import { issues } from './issues-tables.ts';
import type { Issue } from './issues.ts';

/** How many issues of a status clients get at once. */
export const PART_SIZE = 50;
/** The most issues a status gives in one part. */
export const MAX_PART_SIZE = 500;

export interface IssuePart {
  issues: Issue[];
  /** What to pass as `after` for the issues that follow. Missing if these are the last. */
  next: string | null;
}

/** The end of a part: the status, how often its order had changed by then, and the last position. */
interface PartEnd {
  statusId: string;
  orderVersion: number;
  position: number;
}

/**
 * The first issues of each status in their order, or those that follow `after`. Gives an error for a
 * status whose order changed since `after`, because an issue could then be missing or show up twice.
 */
export async function listIssues(
  database: Database,
  asker: Account | undefined,
  statusIds: string[],
  after?: string | null,
  first?: number | null,
): Promise<(IssuePart | ExpectedError)[]> {
  const partSize = first ?? PART_SIZE;
  if (!Number.isInteger(partSize) || partSize < 1 || partSize > MAX_PART_SIZE) {
    throw new ExpectedError('INVALID_INPUT', `The number of issues must be from 1 to ${MAX_PART_SIZE.toString()}.`);
  }
  const visible = visibleProjects(asker);
  const end = after == null ? undefined : readEnd(after);
  const part = database
    .select()
    .from(issues)
    .where(
      and(
        // The index starts with the project, so PostgreSQL needs it to find the first ones at once.
        eq(issues.projectId, statuses.projectId),
        eq(issues.statusId, statuses.id),
        end && gt(issues.position, end.position),
      ),
    )
    .orderBy(asc(issues.position))
    // One more, to see whether any follow.
    .limit(partSize + 1)
    .as('part');
  // A single query, so that the issues always belong to the version of the order next to them.
  const rows = await database
    .select()
    .from(statuses)
    .innerJoin(projects, eq(projects.id, statuses.projectId))
    .leftJoinLateral(part, sql`true`)
    .where(and(visible, inArray(statuses.id, statusIds)))
    .orderBy(asc(part.position));
  return statusIds.map((statusId) => {
    const own = rows.filter(({ status }) => status.id === statusId);
    const orderVersion = own[0]?.status.orderVersion ?? 0;
    if (end && end.statusId !== statusId) return invalidEnd();
    if (end && end.orderVersion !== orderVersion) {
      return new ExpectedError('ORDER_CHANGED', 'The order of these issues changed. Load them from the start.');
    }
    const found = own.flatMap(({ part: issue, project }) =>
      issue ? [{ ...issue, prefix: project.prefix, isArchived: project.archivedAt !== null }] : [],
    );
    const shown = found.slice(0, partSize);
    const last = found.length > partSize ? shown.at(-1) : undefined;
    const next = last ? writeEnd({ statusId, orderVersion, position: last.position }) : null;
    return { issues: shown, next };
  });
}

/** How many issues each status has. */
export async function countIssues(
  database: Database,
  asker: Account | undefined,
  statusIds: string[],
): Promise<number[]> {
  const counts = await database
    .select({ statusId: issues.statusId, total: count() })
    .from(issues)
    .innerJoin(projects, eq(projects.id, issues.projectId))
    .where(and(visibleProjects(asker), inArray(issues.statusId, statusIds)))
    .groupBy(issues.statusId);
  const byStatus = new Map(counts.map(({ statusId, total }) => [statusId, total]));
  return statusIds.map((id) => byStatus.get(id) ?? 0);
}

function writeEnd({ statusId, orderVersion, position }: PartEnd): string {
  return [orderVersion, position, statusId].join('.');
}

function readEnd(text: string): PartEnd {
  const [, orderVersion, position, statusId] = /^(\d{1,10})\.(-?\d{1,16})\.(.+)$/.exec(text) ?? [];
  if (statusId === undefined) throw invalidEnd();
  return { statusId, orderVersion: Number(orderVersion), position: Number(position) };
}

const invalidEnd = () =>
  new ExpectedError('INVALID_INPUT', 'Pass only what `next` gave for this status as `after`.');
