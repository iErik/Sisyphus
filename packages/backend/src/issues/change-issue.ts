import { issueChanges } from '@sisyphus/shared';
import { eq } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAccount } from '../accounts/permissions.ts';
import type { Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { readInput } from '../read-input.ts';
import { findAssignee, findStatus, findTop, isOpenStatus, ISSUE_RULES, noteNewOrder } from './issue-properties.ts';
import { issues } from './issues-tables.ts';
import type { Issue } from './issues.ts';
import { lockIssue } from './lock-project.ts';

/**
 * What to change. Whatever is undefined stays as it is, and only the assignee and cancellation
 * reason can be null.
 */
export interface NewProperties {
  title?: string | null | undefined;
  description?: string | null | undefined;
  /** The version that a new description is based on. */
  descriptionVersion?: number | null | undefined;
  /** The ID of one of the project's statuses. */
  status?: string | null | undefined;
  /** Plain text, up to 500 characters. Empty or null removes it. Only for canceled issues. */
  cancellationReason?: string | null | undefined;
  priority?: Issue['priority'] | null | undefined;
  /** The email of an account, or null for nobody. */
  assignee?: string | null | undefined;
}

/** Changes an issue, and saves either everything or nothing. */
export async function changeIssue(
  database: Database,
  asker: Account | undefined,
  id: string,
  { assignee, cancellationReason, ...others }: NewProperties,
): Promise<Issue> {
  const { id: changedBy } = requireAccount(asker);
  const { title, description, descriptionVersion, status, priority } = withoutNull(others);
  const texts = readInput(issueChanges, ISSUE_RULES, { title, description, cancellationReason });
  if (description !== undefined) requireVersion(descriptionVersion);
  return database.transaction(async (transaction) => {
    const issue = await lockIssue(transaction, asker, id);
    const now = new Date();
    const changes: Partial<Issue> = {};
    if (texts.title !== undefined && texts.title !== issue.title) changes.title = texts.title;
    // The same text again is never a conflict, so that trying again after a lost answer works.
    if (texts.description !== undefined && texts.description !== issue.description) {
      if (descriptionVersion !== issue.descriptionVersion) {
        throw new ExpectedError('DESCRIPTION_CHANGED', 'Someone changed this description in the meantime.');
      }
      changes.description = texts.description;
      changes.descriptionVersion = issue.descriptionVersion + 1;
      changes.descriptionChangedAt = now;
      changes.descriptionChangedBy = changedBy;
    }
    let nextStatus: Awaited<ReturnType<typeof findStatus>> | undefined;
    if (status !== undefined && status !== issue.statusId) {
      nextStatus = await findStatus(transaction, issue.projectId, status);
      changes.statusId = nextStatus.id;
      changes.position = await findTop(transaction, issue.projectId, nextStatus.id);
      if (isOpenStatus(nextStatus.category)) changes.lastOpenStatusId = nextStatus.id;
    }
    if (cancellationReason !== undefined) {
      const current = nextStatus ?? (await findStatus(transaction, issue.projectId, issue.statusId));
      if (current.category !== 'canceled') {
        throw new ExpectedError('ISSUE_NOT_CANCELED', 'Only a canceled issue can have its reason changed.');
      }
      const reason = texts.cancellationReason || null;
      if (reason !== issue.cancellationReason) changes.cancellationReason = reason;
    }
    if (priority !== undefined && priority !== issue.priority) changes.priority = priority;
    if (assignee !== undefined) {
      const assigneeId = assignee === null ? null : await findAssignee(transaction, assignee);
      if (assigneeId !== issue.assigneeId) changes.assigneeId = assigneeId;
    }
    if (Object.keys(changes).length === 0) return issue;
    changes.updatedAt = now;
    await transaction.update(issues).set(changes).where(eq(issues.id, issue.id));
    if (changes.statusId) await noteNewOrder(transaction, issue.statusId, changes.statusId);
    return { ...issue, ...changes };
  });
}

/** Refuses null, which would otherwise look like a way to empty a property. */
function withoutNull<T extends object>(changes: T): { [Key in keyof T]: Exclude<T[Key], null> } {
  if (!Object.values(changes).includes(null)) return changes as { [Key in keyof T]: Exclude<T[Key], null> };
  throw new ExpectedError(
    'INVALID_INPUT',
    'Only the assignee and cancellation reason can be null. Leave out what stays the same.',
  );
}

/** Makes sure that nobody can overwrite a newer description without knowing. */
function requireVersion(version: number | undefined): void {
  if (version !== undefined && Number.isInteger(version) && version >= 1) return;
  throw new ExpectedError('INVALID_INPUT', 'A new description needs the version it is based on.');
}
