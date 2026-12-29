import { eq } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import type { Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { issues } from './issues-tables.ts';
import { canDeleteIssue } from './issues.ts';
import { lockIssue } from './lock-project.ts';

/** Deletes an issue for good. Its number is never used again, because the project counts them. */
export async function deleteIssue(
  database: Database,
  asker: Account | undefined,
  id: string,
): Promise<void> {
  await database.transaction(async (transaction) => {
    const issue = await lockIssue(transaction, asker, id);
    if (!canDeleteIssue(asker, issue)) {
      throw new ExpectedError('NOT_ALLOWED', 'Only an admin or whoever created an issue can delete it.');
    }
    await transaction.delete(issues).where(eq(issues.id, issue.id));
  });
}
