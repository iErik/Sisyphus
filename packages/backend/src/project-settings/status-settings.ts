import { randomUUID } from 'node:crypto';
import { isSameStatusName, STATUS_LIMITS, statusChanges, statusDetails } from '@sisyphus/shared';
import { and, eq, gte, sql } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import type { Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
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
    const { projectId } = await findAnyStatus(transaction, asker, id);
    await lockSettings(transaction, asker, projectId);
    // Again, because someone may have changed or deleted it while this waited.
    const status = await findAnyStatus(transaction, asker, id);
    const changed = { name: texts.name ?? status.name, color: color ?? status.color };
    if (changed.name !== status.name) {
      const others = await listStatuses(transaction, asker, [projectId]);
      requireFreeName(others.filter((other) => other.id !== id), changed.name);
    }
    await transaction.update(statuses).set(changed).where(eq(statuses.id, id));
    return { ...status, ...changed };
  });
}

function requireFreeName(others: Status[], name: string) {
  const holder = others.find((other) => isSameStatusName(other.name, name));
  if (!holder) return;
  throw new ExpectedError('STATUS_NAME_IN_USE', `This project already has a status named “${holder.name}”.`);
}
