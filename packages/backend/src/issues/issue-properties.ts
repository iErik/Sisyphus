import { ISSUE_LIMITS, ONE_LINE } from '@sisyphus/shared';
import { and, eq, inArray, min, sql } from 'drizzle-orm';
import { accounts } from '../accounts/accounts-tables.ts';
import type { Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { statuses } from '../projects/projects-tables.ts';
import type { Status } from '../projects/projects.ts';
import { issues } from './issues-tables.ts';

export const ISSUE_RULES = {
  title: `The title must have 1 to ${ISSUE_LIMITS.title.max.toString()} characters, on one line.`,
  description: `The description must have at most ${ISSUE_LIMITS.description.max.toString()} characters.`,
  cancellationReason: `The reason must have at most ${ISSUE_LIMITS.cancellationReason.max.toString()} characters. Control characters are not allowed, except for tabs and line breaks.`,
};

/** How far apart two neighbors start. Leaves room to move about 20 issues to the same place. */
export const POSITION_GAP = 2 ** 20;

const OPEN_CATEGORIES = new Set<Status['category']>(['not_started', 'active']);

/** Whether a status is open, meaning an issue can be reopened into it. */
export const isOpenStatus = (category: Status['category']): boolean => OPEN_CATEGORIES.has(category);

/** Makes sure that the project has this status, or gives its Backlog. */
export async function findStatus(
  transaction: Transaction,
  projectId: string,
  id: string | null | undefined,
): Promise<Pick<Status, 'id' | 'category'>> {
  // Compares here, because PostgreSQL can't look for some texts, such as one with a null character.
  const all = await transaction
    .select({ id: statuses.id, category: statuses.category, isBacklog: statuses.isBacklog })
    .from(statuses)
    .where(eq(statuses.projectId, projectId));
  const status = all.find((one) => (id == null ? one.isBacklog : one.id === id));
  if (status) return { id: status.id, category: status.category };
  throw new ExpectedError('STATUS_UNKNOWN', 'This project has no such status.');
}

export async function findAssignee(transaction: Transaction, input: string): Promise<string> {
  const email = input.trim().toLowerCase();
  const [account] = ONE_LINE.test(email)
    ? await transaction
        .select({ id: accounts.id })
        .from(accounts)
        .where(eq(accounts.email, email))
    : [];
  if (account) return account.id;
  throw new ExpectedError('ACCOUNT_UNKNOWN', 'There is no account with this email.');
}

/** A position above every issue of a status. */
export async function findTop(
  transaction: Transaction,
  projectId: string,
  statusId: string,
): Promise<number> {
  const [first] = await transaction
    .select({ position: min(issues.position) })
    .from(issues)
    // The index starts with the project, so PostgreSQL needs it to find the first one at once.
    .where(and(eq(issues.projectId, projectId), eq(issues.statusId, statusId)));
  return (first?.position ?? 0) - POSITION_GAP;
}

/** Tells whoever is loading these statuses in parts that the order of their issues changed. */
export async function noteNewOrder(transaction: Transaction, ...statusIds: string[]): Promise<void> {
  await transaction
    .update(statuses)
    .set({ orderVersion: sql`${statuses.orderVersion} + 1` })
    .where(inArray(statuses.id, statusIds));
}
