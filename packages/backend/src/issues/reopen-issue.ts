import { eq } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAccount } from '../accounts/permissions.ts';
import type { Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { statuses } from '../projects/projects-tables.ts';
import { findTop, isOpenStatus, noteNewOrder } from './issue-properties.ts';
import { issues } from './issues-tables.ts';
import type { Issue } from './issues.ts';
import { lockIssue } from './lock-project.ts';

/**
 * Moves a canceled issue to the top of its last open status, or to Backlog if there is none. Keeps
 * any cancellation reason, so it shows again if the issue is canceled again.
 */
export async function reopenIssue(
  database: Database,
  asker: Account | undefined,
  id: string,
): Promise<Issue> {
  requireAccount(asker);
  return database.transaction(async (transaction) => {
    const issue = await lockIssue(transaction, asker, id);
    const all = await transaction
      .select({ id: statuses.id, category: statuses.category, isBacklog: statuses.isBacklog })
      .from(statuses)
      .where(eq(statuses.projectId, issue.projectId));
    const current = all.find((status) => status.id === issue.statusId);
    if (current?.category !== 'canceled') {
      throw new ExpectedError('ISSUE_NOT_CANCELED', 'Only a canceled issue can be reopened.');
    }
    const earlier = issue.lastOpenStatusId
      ? all.find((status) => status.id === issue.lastOpenStatusId && isOpenStatus(status.category))
      : undefined;
    const target = earlier ?? all.find((status) => status.isBacklog);
    if (!target) throw new Error(`Project ${issue.projectId} has no Backlog status`);
    const changes = {
      statusId: target.id,
      lastOpenStatusId: target.id,
      position: await findTop(transaction, issue.projectId, target.id),
      updatedAt: new Date(),
    };
    await transaction.update(issues).set(changes).where(eq(issues.id, issue.id));
    await noteNewOrder(transaction, issue.statusId, target.id);
    return { ...issue, ...changes };
  });
}
