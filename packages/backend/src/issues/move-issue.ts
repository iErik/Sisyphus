import { and, asc, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAccount } from '../accounts/permissions.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { parseIssueId } from './issue-id.ts';
import { findStatus, findTop, isOpenStatus, noteNewOrder, POSITION_GAP } from './issue-properties.ts';
import { issues } from './issues-tables.ts';
import type { Issue } from './issues.ts';
import { lockIssue } from './lock-project.ts';

export interface NewPlace {
  /** The ID of one of the project's statuses. */
  status: string;
  /** The ID of the issue to land directly under. Without one, it goes to the top. */
  below?: string | null | undefined;
}

type Neighbor = Pick<Issue, 'id' | 'position'>;

/** Moves an issue within its status or to another one. */
export async function moveIssue(
  database: Database,
  asker: Account | undefined,
  id: string,
  { status, below }: NewPlace,
): Promise<Issue> {
  requireAccount(asker);
  return database.transaction(async (transaction) => {
    const issue = await lockIssue(transaction, asker, id);
    const target = await findStatus(transaction, issue.projectId, status);
    const statusId = target.id;
    const above = below == null ? undefined : await findNeighbor(transaction, issue, statusId, below);
    if (above?.id === issue.id) {
      throw new ExpectedError('INVALID_INPUT', "An issue can't be moved below itself.");
    }
    const isSameStatus = statusId === issue.statusId;
    if (isSameStatus && (await findAbove(transaction, issue))?.id === above?.id) return issue;
    const position = above
      ? await findPlaceBelow(transaction, issue.projectId, statusId, above)
      : await findTop(transaction, issue.projectId, statusId);
    // Moving it within its status doesn't count as a change.
    const changes = {
      position,
      ...(!isSameStatus && {
        statusId,
        ...(isOpenStatus(target.category) && { lastOpenStatusId: statusId }),
        updatedAt: new Date(),
      }),
    };
    await transaction.update(issues).set(changes).where(eq(issues.id, issue.id));
    await noteNewOrder(transaction, issue.statusId, statusId);
    return { ...issue, ...changes };
  });
}

/** The issue to land under, unless it's gone or no longer has this status. */
async function findNeighbor(
  transaction: Transaction,
  { projectId, prefix }: Issue,
  statusId: string,
  id: string,
): Promise<Neighbor> {
  const parts = parseIssueId(id);
  const [neighbor] =
    parts?.prefix === prefix
      ? await transaction
          .select({ id: issues.id, position: issues.position })
          .from(issues)
          .where(and(inStatus(projectId, statusId), eq(issues.number, parts.number)))
      : [];
  if (neighbor) return neighbor;
  throw new ExpectedError('PLACE_GONE', 'The issue to land under no longer has this status.');
}

/** The issue directly above this one in its status. */
async function findAbove(transaction: Transaction, issue: Issue): Promise<Neighbor | undefined> {
  const [above] = await transaction
    .select({ id: issues.id, position: issues.position })
    .from(issues)
    .where(and(inStatus(issue.projectId, issue.statusId), lt(issues.position, issue.position)))
    .orderBy(desc(issues.position))
    .limit(1);
  return above;
}

/** A position between a neighbor and whatever follows it. */
async function findPlaceBelow(
  transaction: Transaction,
  projectId: string,
  statusId: string,
  neighbor: Neighbor,
): Promise<number> {
  const all = inStatus(projectId, statusId);
  const [following] = await transaction
    .select({ position: issues.position })
    .from(issues)
    .where(and(all, gt(issues.position, neighbor.position)))
    .orderBy(asc(issues.position))
    .limit(1);
  if (!following) return neighbor.position + POSITION_GAP;
  const middle = Math.floor((neighbor.position + following.position) / 2);
  if (middle > neighbor.position) return middle;
  // No room is left between the two, so every issue of the status gets a new position.
  const places = transaction
    .select({ id: issues.id, place: sql<number>`row_number() over (order by ${issues.position})`.as('place') })
    .from(issues)
    .where(all)
    .as('places');
  const [spread] = await transaction
    .update(issues)
    .set({ position: sql`${places.place} * ${POSITION_GAP}` })
    .from(places)
    .where(eq(issues.id, places.id))
    .returning({ id: issues.id, position: issues.position })
    .then((rows) => rows.filter(({ id }) => id === neighbor.id));
  if (!spread) throw new Error('The neighbor disappeared from its locked project');
  return findPlaceBelow(transaction, projectId, statusId, spread);
}

// The index starts with the project, so PostgreSQL needs it to find a place at once.
const inStatus = (projectId: string, statusId: string) =>
  and(eq(issues.projectId, projectId), eq(issues.statusId, statusId));
