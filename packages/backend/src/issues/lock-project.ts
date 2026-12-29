import { isIssuePrefix } from '@sisyphus/shared';
import { and, eq } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import type { Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { projects } from '../projects/projects-tables.ts';
import { projectNotFound, visibleProjects, type Project } from '../projects/projects.ts';
import { findIssue, type Issue } from './issues.ts';

/**
 * Gives a project whose issues are about to change, and makes everyone else who wants to change them
 * wait until the transaction ends. So numbers and positions are given out one at a time. Refuses an
 * archived project.
 */
export async function lockProject(
  transaction: Transaction,
  asker: Account | undefined,
  prefix: string,
): Promise<Project> {
  const visible = visibleProjects(asker);
  const [project] = isIssuePrefix(prefix)
    ? await transaction
        .select()
        .from(projects)
        .where(and(visible, eq(projects.prefix, prefix.toUpperCase())))
        .for('no key update')
    : [];
  if (!project) throw projectNotFound();
  if (!project.archivedAt) return project;
  throw new ExpectedError('PROJECT_ARCHIVED', "This project is archived, so its issues can't change.");
}

/** Gives an issue that is about to change, and locks its project like `lockProject`. */
export async function lockIssue(
  transaction: Transaction,
  asker: Account | undefined,
  id: string,
): Promise<Issue> {
  const { prefix } = await findIssue(transaction, asker, id);
  await lockProject(transaction, asker, prefix);
  // Again, because someone may have changed or deleted it while this waited.
  return findIssue(transaction, asker, id);
}
