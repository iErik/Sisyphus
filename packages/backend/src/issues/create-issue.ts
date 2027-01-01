import { randomUUID } from 'node:crypto';
import { issueDetails, type IssueDetails } from '@sisyphus/shared';
import { eq } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAccount } from '../accounts/permissions.ts';
import type { Database } from '../database/database.ts';
import { projects } from '../projects/projects-tables.ts';
import { readInput } from '../read-input.ts';
import { findAssignee, findStatus, findTop, isOpenStatus, ISSUE_RULES, noteNewOrder } from './issue-properties.ts';
import { issues } from './issues-tables.ts';
import type { Issue } from './issues.ts';
import { lockProject } from './lock-project.ts';

export interface NewIssue extends Omit<IssueDetails, 'description'> {
  /** The prefix of the project it belongs to. */
  project: string;
  description?: string | null | undefined;
  /** The ID of a status. Without one, it gets the project's first. */
  status?: string | null | undefined;
  priority?: Issue['priority'] | null | undefined;
  /** The email of an account. */
  assignee?: string | null | undefined;
}

/** Creates an issue at the top of its status. */
export async function createIssue(
  database: Database,
  asker: Account | undefined,
  { project: prefix, status, priority, assignee, title, description }: NewIssue,
): Promise<Issue> {
  const { id: createdBy } = requireAccount(asker);
  const details = readInput(issueDetails, ISSUE_RULES, { title, description: description ?? '' });
  return database.transaction(async (transaction) => {
    const project = await lockProject(transaction, asker, prefix);
    const number = project.lastIssueNumber + 1;
    const target = await findStatus(transaction, project.id, status);
    const now = new Date();
    const issue = {
      ...details,
      id: randomUUID(),
      projectId: project.id,
      number,
      statusId: target.id,
      lastOpenStatusId: isOpenStatus(target.category) ? target.id : null,
      cancellationReason: null,
      priority: priority ?? 'none',
      assigneeId: assignee == null ? null : await findAssignee(transaction, assignee),
      createdBy,
      position: await findTop(transaction, project.id, target.id),
      createdAt: now,
      updatedAt: now,
      descriptionVersion: 1,
      descriptionChangedAt: now,
      descriptionChangedBy: createdBy,
    };
    await transaction.insert(issues).values(issue);
    await noteNewOrder(transaction, target.id);
    await transaction
      .update(projects)
      .set({ lastIssueNumber: number })
      .where(eq(projects.id, project.id));
    return { ...issue, prefix: project.prefix, isArchived: false };
  });
}
