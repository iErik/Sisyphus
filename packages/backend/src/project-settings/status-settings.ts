import { randomUUID } from 'node:crypto';
import { isSameStatusName, STATUS_LIMITS, statusChanges, statusDetails } from '@sisyphus/shared';
import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { findStatus, isOpenStatus, noteNewOrder, POSITION_GAP } from '../issues/issue-properties.ts';
import { issues } from '../issues/issues-tables.ts';
import { statusCategories, statuses } from '../projects/projects-tables.ts';
import { findAnyStatus, listStatuses, type Status } from '../projects/projects.ts';
import { readInput } from '../read-input.ts';
import { lockSettings } from './project-settings.ts';

const STATUS_RULES = {
  name: `The name must have 1 to ${STATUS_LIMITS.name.max.toString()} characters, on one line.`,
};

const DEFAULT_COLORS: Record<Status['category'], Status['color']> = {
  not_started: 'gray',
  active: 'yellow',
  done: 'green',
  canceled: 'red',
};

interface NewStatus extends Pick<Status, 'name' | 'category'> {
  color?: Status['color'] | null | undefined;
}

/** Adds a status to a project, as the last one of its category. */
export async function addStatus(
  database: Database,
  asker: Account | undefined,
  projectId: string,
  { category, color, ...details }: NewStatus,
): Promise<Status> {
  requireAdmin(asker);
  const { name } = readInput(statusDetails, STATUS_RULES, details);
  return database.transaction(async (transaction) => {
    const project = await lockSettings(transaction, asker, projectId);
    const existing = await listStatuses(transaction, asker, [project.id]);
    requireFreeName(existing, name);
    if (existing.length >= STATUS_LIMITS.perProject) {
      const limit = STATUS_LIMITS.perProject.toString();
      throw new ExpectedError('TOO_MANY_STATUSES', `A project can have at most ${limit} statuses.`);
    }

    // The category may have none, and then it comes after the categories before it.
    const order = statusCategories.enumValues;
    const before = existing.filter((status) => order.indexOf(status.category) <= order.indexOf(category));
    const position = Math.max(-1, ...before.map((status) => status.position)) + 1;
    await transaction
      .update(statuses)
      .set({ position: sql`${statuses.position} + 1` })
      .where(and(eq(statuses.projectId, project.id), gte(statuses.position, position)));
    const id = randomUUID();
    const values = { id, projectId: project.id, name, category, color: color ?? DEFAULT_COLORS[category], position };
    await transaction.insert(statuses).values(values);
    return { ...values, isBacklog: false, orderVersion: 0 };
  });
}

/** What to change. Whatever is missing stays as it is. */
interface StatusChanges {
  name?: string | null | undefined;
  color?: Status['color'] | null | undefined;
}

/** Changes the name or the color of a status, also of Backlog. */
export async function changeStatus(
  database: Database,
  asker: Account | undefined,
  id: string,
  { name, color }: StatusChanges,
): Promise<Status> {
  requireAdmin(asker);
  const texts = readInput(statusChanges, STATUS_RULES, { name: name ?? undefined });
  return database.transaction(async (transaction) => {
    const status = await lockStatus(transaction, asker, id);
    const changed = { name: texts.name ?? status.name, color: color ?? status.color };
    if (changed.name !== status.name) {
      const others = await listStatuses(transaction, asker, [status.projectId]);
      requireFreeName(others.filter((other) => other.id !== id), changed.name);
    }
    await transaction.update(statuses).set(changed).where(eq(statuses.id, id));
    return { ...status, ...changed };
  });
}

/** Where a status lands when it is moved within its category. */
export interface StatusPlace {
  /** The ID of the status to land directly under. Without one, it goes first in its category (after Backlog). */
  below?: string | null | undefined;
}

/** Moves a status within its category, keeping Backlog first. */
export async function moveStatus(
  database: Database,
  asker: Account | undefined,
  id: string,
  { below }: StatusPlace,
): Promise<Status> {
  requireAdmin(asker);
  return database.transaction(async (transaction) => {
    const status = await lockStatus(transaction, asker, id);
    if (status.isBacklog) {
      throw new ExpectedError('BACKLOG_IMMOVABLE', "Backlog always stays first, so it can't be moved.");
    }
    if (below === id) throw new ExpectedError('INVALID_INPUT', "A status can't be moved below itself.");
    const all = await listStatuses(transaction, asker, [status.projectId]);
    const remaining = all.filter((one) => one.id !== status.id);
    let insertAt: number;
    if (below != null) {
      const under = remaining.find((one) => one.id === below);
      if (!under) throw new ExpectedError('PLACE_GONE', 'The status to land under is no longer there.');
      if (under.category !== status.category) {
        throw new ExpectedError('INVALID_INPUT', 'A status can only move within its category.');
      }
      insertAt = remaining.indexOf(under) + 1;
    } else {
      const first = remaining.findIndex((one) => one.category === status.category);
      // A status alone in its category is already first there.
      if (first < 0) return status;
      insertAt = remaining[first]?.isBacklog ? first + 1 : first;
    }
    // Nothing can land before Backlog, even if the order somehow differs from the usual one.
    if (status.category === 'not_started') {
      const backlogAt = remaining.findIndex((one) => one.isBacklog);
      if (backlogAt >= 0 && insertAt <= backlogAt) insertAt = backlogAt + 1;
    }
    const next = [...remaining.slice(0, insertAt), status, ...remaining.slice(insertAt)];
    if (next.every((one, position) => one.id === all[position]?.id)) return status;
    for (const [position, one] of next.entries()) {
      if (one.position !== position) await transaction.update(statuses).set({ position }).where(eq(statuses.id, one.id));
    }
    return { ...status, position: next.findIndex((one) => one.id === status.id) };
  });
}

/** What to do with the issues of a status that is about to be deleted. */
export interface StatusDeletion {
  /** The ID of the status that takes its issues. Can't be combined with `expectedIssues`. */
  moveTo?: string | null | undefined;
  /** How many issues the admin was told the status has, to delete them with it. */
  expectedIssues?: number | null | undefined;
}

/**
 * Deletes a status, after moving its issues to another status or deleting them too. The caller must
 * say which with `moveTo` or `expectedIssues` when it has issues. Returns the deleted status.
 */
export async function deleteStatus(
  database: Database,
  asker: Account | undefined,
  id: string,
  { moveTo, expectedIssues }: StatusDeletion,
): Promise<Status> {
  requireAdmin(asker);
  if (moveTo != null && expectedIssues != null) {
    throw new ExpectedError('INVALID_INPUT', 'Choose a status to move the issues to, or to delete them, not both.');
  }
  if (expectedIssues != null && (!Number.isInteger(expectedIssues) || expectedIssues < 0)) {
    throw new ExpectedError('INVALID_INPUT', 'The number of issues must be zero or more.');
  }
  return database.transaction(async (transaction) => {
    const status = await lockStatus(transaction, asker, id);
    if (status.isBacklog) {
      throw new ExpectedError(
        'BACKLOG_UNDELETABLE',
        "Backlog can't be deleted. You can rename it or change its color instead.",
      );
    }
    const held = await transaction
      .select({ id: issues.id, position: issues.position })
      .from(issues)
      .where(and(eq(issues.projectId, status.projectId), eq(issues.statusId, status.id)))
      .orderBy(asc(issues.position), asc(issues.id));
    let target: Pick<Status, 'id' | 'category'> | undefined;
    if (moveTo != null) {
      if (moveTo === status.id) {
        throw new ExpectedError('INVALID_INPUT', 'Choose another status to move the issues to.');
      }
      target = await findStatus(transaction, status.projectId, moveTo);
    }
    if (expectedIssues != null && expectedIssues !== held.length) throw issuesChanged(held.length);
    if (held.length > 0) {
      if (target) await moveIssues(transaction, status, target, held);
      else if (expectedIssues == null) throw issuesChanged(held.length);
      else {
        await transaction
          .delete(issues)
          .where(and(eq(issues.projectId, status.projectId), eq(issues.statusId, status.id)));
      }
    }
    await transaction.delete(statuses).where(eq(statuses.id, status.id));
    return status;
  });
}

/** Puts the issues below the ones the target has, in the order they had, without counting as a change to them. */
async function moveIssues(
  transaction: Transaction,
  status: Status,
  target: Pick<Status, 'id' | 'category'>,
  held: { id: string; position: number }[],
): Promise<void> {
  const [last] = await transaction
    .select({ position: issues.position })
    .from(issues)
    .where(and(eq(issues.projectId, status.projectId), eq(issues.statusId, target.id)))
    .orderBy(desc(issues.position))
    .limit(1);
  const start = last?.position ?? 0;
  const isOpen = isOpenStatus(target.category);
  for (const [index, issue] of held.entries()) {
    await transaction
      .update(issues)
      .set({
        statusId: target.id,
        position: start + (index + 1) * POSITION_GAP,
        ...(isOpen && { lastOpenStatusId: target.id }),
      })
      .where(eq(issues.id, issue.id));
  }
  await noteNewOrder(transaction, target.id);
}

const issuesChanged = (count: number) =>
  new ExpectedError(
    'STATUS_ISSUES_CHANGED',
    `This status now has ${count.toString()} ${count === 1 ? 'issue' : 'issues'}. Nothing was deleted.`,
  );

/** Gives a status whose settings are about to change, and locks its project like `lockSettings`. */
async function lockStatus(transaction: Transaction, asker: Account | undefined, id: string): Promise<Status> {
  const { projectId } = await findAnyStatus(transaction, asker, id);
  await lockSettings(transaction, asker, projectId);
  // Again, because someone may have changed or deleted it while this waited.
  return findAnyStatus(transaction, asker, id);
}

function requireFreeName(others: Status[], name: string) {
  const holder = others.find((other) => isSameStatusName(other.name, name));
  if (!holder) return;
  throw new ExpectedError('STATUS_NAME_IN_USE', `This project already has a status named “${holder.name}”.`);
}
