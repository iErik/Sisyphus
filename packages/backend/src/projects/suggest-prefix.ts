import { ISSUE_PREFIX_LIMITS, isIssuePrefix } from '@sisyphus/shared';
import type { Account } from '../accounts/accounts.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import type { Database } from '../database/database.ts';
import { projects } from './projects-tables.ts';

/** Leaves room for a number up to 99. */
const LETTERS = 4;

/**
 * An issue prefix for a project with this name, such as READ for "Reading list", or READ2 if that's
 * taken. Only for admins, because it shows which prefixes are taken.
 */
export async function suggestPrefix(
  database: Database,
  asker: Account | undefined,
  name: string,
): Promise<string> {
  requireAdmin(asker);
  const rows = await database.select({ prefix: projects.prefix }).from(projects);
  const taken = new Set(rows.map(({ prefix }) => prefix));
  const start = startOf(name);
  let suggestion = start;
  for (let number = 2; !isIssuePrefix(suggestion) || taken.has(suggestion); number += 1) {
    const ending = number.toString();
    suggestion = start.slice(0, ISSUE_PREFIX_LIMITS.max - ending.length) + ending;
  }
  return suggestion;
}

/** The first letters and numbers that a prefix can have, starting at a letter. */
function startOf(name: string): string {
  // Splits letters like "é" into the letter and its accent, which is then left out.
  const usable = name.normalize('NFKD').replace(/[^a-z0-9]/gi, '').replace(/^\d+/, '');
  return usable.slice(0, LETTERS).toUpperCase() || 'PROJ';
}
