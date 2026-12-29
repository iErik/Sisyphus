import { randomUUID } from 'node:crypto';
import { ISSUE_LIMITS, isIssuePrefix, issueDetails, ONE_LINE, type IssueDetails } from '@sisyphus/shared';
import { and, eq, min } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { accounts } from '../accounts/accounts-tables.ts';
import { requireAccount } from '../accounts/permissions.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { projects, statuses } from '../projects/projects-tables.ts';
import { projectNotFound, visibleProjects, type Project } from '../projects/projects.ts';
import { readInput } from '../read-input.ts';
import { issues } from './issues-tables.ts';
import type { Issue } from './issues.ts';

const ISSUE_RULES = {
  title: `The title must have 1 to ${ISSUE_LIMITS.title.max.toString()} characters, on one line.`,
  description: `The description must have at most ${ISSUE_LIMITS.description.max.toString()} characters.`,
};

/** How far apart two neighbors start. Leaves room to move about 20 issues to the same place. */
const POSITION_GAP = 2 ** 20;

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
    const statusId = await findStatus(transaction, project.id, status);
    const now = new Date();
    const issue = {
      ...details,
      id: randomUUID(),
      projectId: project.id,
      number,
      statusId,
      priority: priority ?? 'none',
      assigneeId: assignee == null ? null : await findAssignee(transaction, assignee),
      createdBy,
      position: await findTop(transaction, project.id, statusId),
      createdAt: now,
      updatedAt: now,
    };
    await transaction.insert(issues).values(issue);
    await transaction
      .update(projects)
      .set({ lastIssueNumber: number })
      .where(eq(projects.id, project.id));
    return { ...issue, prefix: project.prefix };
  });
}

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

/** Makes sure that the project has this status, or gives its first one. */
async function findStatus(
  transaction: Transaction,
  projectId: string,
  id: string | null | undefined,
): Promise<string> {
  // Compares here, because PostgreSQL can't look for some texts, such as one with a null character.
  const all = await transaction
    .select({ id: statuses.id })
    .from(statuses)
    .where(eq(statuses.projectId, projectId))
    .orderBy(statuses.position, statuses.id);
  const status = id == null ? all[0] : all.find((one) => one.id === id);
  if (status) return status.id;
  throw new ExpectedError('STATUS_UNKNOWN', 'This project has no such status.');
}

async function findAssignee(transaction: Transaction, input: string): Promise<string> {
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
async function findTop(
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
