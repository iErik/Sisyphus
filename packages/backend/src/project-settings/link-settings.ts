import { randomUUID } from 'node:crypto';
import { PROJECT_LINK_LIMITS, projectLinkChanges, projectLinkDetails } from '@sisyphus/shared';
import { eq } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import type { Database } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { projectLinks } from '../projects/projects-tables.ts';
import { findProjectLink, listProjectLinks, type ProjectLink } from '../projects/projects.ts';
import { readInput } from '../read-input.ts';
import { lockSettings } from './project-settings.ts';

const LINK_RULES = {
  url: `The address must be a web address of up to ${PROJECT_LINK_LIMITS.url.max.toString()} characters, without a username or password.`,
  name: `The name must have at most ${PROJECT_LINK_LIMITS.name.max.toString()} characters, on one line.`,
};

export async function addProjectLink(database: Database, asker: Account | undefined, projectId: string, { url, name }: { url: string; name?: string | null | undefined }): Promise<ProjectLink> {
  requireAdmin(asker);
  const details = readInput(projectLinkDetails, LINK_RULES, { url, name: name ?? undefined });
  return database.transaction(async (transaction) => {
    const project = await lockSettings(transaction, asker, projectId);
    const existing = await listProjectLinks(transaction, asker, [project.id]);
    if (existing.length >= PROJECT_LINK_LIMITS.perProject) {
      throw new ExpectedError('TOO_MANY_LINKS', `A project can have at most ${PROJECT_LINK_LIMITS.perProject.toString()} links.`);
    }
    const position = Math.max(-1, ...existing.map((link) => link.position)) + 1;
    const values = { id: randomUUID(), projectId: project.id, url: details.url, name: details.name || null, position };
    await transaction.insert(projectLinks).values(values);
    return values;
  });
}

export async function changeProjectLink(database: Database, asker: Account | undefined, id: string, { url, name }: { url?: string | null | undefined; name?: string | null | undefined }): Promise<ProjectLink> {
  requireAdmin(asker);
  const texts = readInput(projectLinkChanges, LINK_RULES, { url: url ?? undefined, name: name ?? undefined });
  return database.transaction(async (transaction) => {
    await lockSettings(transaction, asker, (await findProjectLink(transaction, asker, id)).projectId);
    const link = await findProjectLink(transaction, asker, id);
    const changed = { url: texts.url ?? link.url, name: texts.name !== undefined ? texts.name || null : link.name };
    await transaction.update(projectLinks).set(changed).where(eq(projectLinks.id, id));
    return { ...link, ...changed };
  });
}

export async function removeProjectLink(database: Database, asker: Account | undefined, id: string): Promise<ProjectLink> {
  requireAdmin(asker);
  return database.transaction(async (transaction) => {
    await lockSettings(transaction, asker, (await findProjectLink(transaction, asker, id)).projectId);
    const link = await findProjectLink(transaction, asker, id);
    await transaction.delete(projectLinks).where(eq(projectLinks.id, id));
    return link;
  });
}

export interface LinkPlace {
  /** The ID of the link to land directly under. Without one, it goes to the top. */
  below?: string | null | undefined;
}

export async function moveProjectLink(database: Database, asker: Account | undefined, id: string, { below }: LinkPlace): Promise<ProjectLink> {
  requireAdmin(asker);
  return database.transaction(async (transaction) => {
    await lockSettings(transaction, asker, (await findProjectLink(transaction, asker, id)).projectId);
    const link = await findProjectLink(transaction, asker, id);
    if (below === id) throw new ExpectedError('INVALID_INPUT', "A link can't be moved below itself.");
    const links = await listProjectLinks(transaction, asker, [link.projectId]);
    const remaining = links.filter((one) => one.id !== link.id);
    let insertAt = 0;
    if (below != null) {
      const at = remaining.findIndex((one) => one.id === below);
      if (at < 0) throw new ExpectedError('PLACE_GONE', 'The link to land under is no longer there.');
      insertAt = at + 1;
    }
    const next = [...remaining.slice(0, insertAt), link, ...remaining.slice(insertAt)];
    if (next.every((one, position) => one.id === links[position]?.id)) return link;
    for (const [position, one] of next.entries()) {
      if (one.position !== position) await transaction.update(projectLinks).set({ position }).where(eq(projectLinks.id, one.id));
    }
    return { ...link, position: next.findIndex((one) => one.id === link.id) };
  });
}
