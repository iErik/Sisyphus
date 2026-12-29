import { issueChanges } from '@sisyphus/shared';
import { eq } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAccount } from '../accounts/permissions.ts';
import type { Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { readInput } from '../read-input.ts';
import { findAssignee, findStatus, findTop, ISSUE_RULES } from './issue-properties.ts';
import { issues } from './issues-tables.ts';
import type { Issue } from './issues.ts';
import { lockIssue } from './lock-project.ts';

/** What to change. Whatever is undefined stays as it is. */
export interface NewProperties {
  title?: string | undefined;
  description?: string | undefined;
  /** The version that a new description is based on. */
  descriptionVersion?: number | undefined;
  /** The ID of one of the project's statuses. */
  status?: string | undefined;
  priority?: Issue['priority'] | undefined;
  /** The email of an account, or null for nobody. */
  assignee?: string | null | undefined;
}

/** Changes an issue, and saves either everything or nothing. */
export async function changeIssue(
  database: Database,
  asker: Account | undefined,
  id: string,
  { title, description, descriptionVersion, status, priority, assignee }: NewProperties,
): Promise<Issue> {
  const { id: changedBy } = requireAccount(asker);
  const texts = readInput(issueChanges, ISSUE_RULES, { title, description });
  return database.transaction(async (transaction) => {
    const issue = await lockIssue(transaction, asker, id);
    const now = new Date();
    const changes: Partial<Issue> = {};
    if (texts.title !== undefined && texts.title !== issue.title) changes.title = texts.title;
    // The same text again is never a conflict, so that trying again after a lost answer works.
    if (texts.description !== undefined && texts.description !== issue.description) {
      requireLatestVersion(issue, descriptionVersion);
      changes.description = texts.description;
      changes.descriptionVersion = issue.descriptionVersion + 1;
      changes.descriptionChangedAt = now;
      changes.descriptionChangedBy = changedBy;
    }
    if (status !== undefined && status !== issue.statusId) {
      changes.statusId = await findStatus(transaction, issue.projectId, status);
      changes.position = await findTop(transaction, issue.projectId, status);
    }
    if (priority !== undefined && priority !== issue.priority) changes.priority = priority;
    if (assignee !== undefined) {
      const assigneeId = assignee === null ? null : await findAssignee(transaction, assignee);
      if (assigneeId !== issue.assigneeId) changes.assigneeId = assigneeId;
    }
    if (Object.keys(changes).length === 0) return issue;
    changes.updatedAt = now;
    await transaction.update(issues).set(changes).where(eq(issues.id, issue.id));
    return { ...issue, ...changes };
  });
}

/** Refuses a description that is based on an older one, so that nobody overwrites text they never saw. */
function requireLatestVersion(issue: Issue, version: number | undefined): void {
  if (version === issue.descriptionVersion) return;
  if (version === undefined) {
    throw new ExpectedError('INVALID_INPUT', 'A new description needs the version it is based on.');
  }
  throw new ExpectedError('DESCRIPTION_CHANGED', 'Someone changed this description in the meantime.');
}
