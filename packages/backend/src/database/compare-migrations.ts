import { isDeepStrictEqual } from 'node:util';
import type { MigrationEntry } from './migration-index.ts';

// Clocks differ a little between computers.
const CLOCK_ALLOWANCE_MS = 5 * 60 * 1000;

const RESTORE = 'Restore it. To change the tables, add a new migration.';
const REGENERATE =
  'Delete its SQL file, snapshot and index entry, then run "pnpm db:generate" again.';

export interface Comparison {
  /** The base's index. */
  base: MigrationEntry[];
  /** This branch's index. */
  current: MigrationEntry[];
  /** The names of this branch's SQL files, without `.sql`. */
  sqlFiles: string[];
  /** The names of the base's SQL files that are different or missing on this branch. */
  changedSqlFiles: string[];
  now: number;
}

/** Describes everything that would leave databases with different tables, and how to fix it. */
export function findProblems(comparison: Comparison): string[] {
  return [
    ...findChangedMigrations(comparison),
    ...findMisplacedMigrations(comparison),
    ...findRepeatedMigrations(comparison),
    ...findMissingFiles(comparison),
    ...findUnlistedFiles(comparison),
  ];
}

function findChangedMigrations({ base, current, changedSqlFiles }: Comparison): string[] {
  const problems: string[] = [];
  const kept = base.filter(({ tag }) => includes(current, tag));
  const listed = current.filter(({ tag }) => includes(base, tag));

  for (const { tag } of base) {
    if (includes(current, tag)) continue;
    problems.push(
      `${tag} is on the base, but not in the index here. If this branch is behind the base, merge the base into it. If it isn't, restore the migration. To change the tables, add a new one.`,
    );
  }
  for (const [position, entry] of kept.entries()) {
    if (!isDeepStrictEqual(listed[position], entry)) {
      problems.push(`${entry.tag} is on the base, but its index entry was changed or moved. ${RESTORE}`);
    }
    if (changedSqlFiles.includes(entry.tag)) {
      problems.push(`${entry.tag} is on the base, but its SQL file was changed or deleted. ${RESTORE}`);
    }
  }
  return problems;
}

function findMisplacedMigrations({ base, current, now }: Comparison): string[] {
  const problems: string[] = [];
  const lastFromBase = current.findLastIndex(({ tag }) => includes(base, tag));
  let latest = base.reduce<MigrationEntry | undefined>(later, undefined);

  for (const [position, entry] of current.entries()) {
    if (includes(base, entry.tag) || isRepeated(current, entry, position)) continue;
    if (latest && entry.when <= latest.when) {
      problems.push(
        `${entry.tag} is dated ${date(entry)}, which isn't later than ${latest.tag} (${date(latest)}), so databases that have ${latest.tag} would skip it. ${REGENERATE}`,
      );
    } else if (position < lastFromBase) {
      problems.push(
        `${entry.tag} is listed in the index before a migration from the base, so new databases would apply them in another order. ${REGENERATE}`,
      );
    }
    if (entry.when > now + CLOCK_ALLOWANCE_MS) {
      problems.push(
        `${entry.tag} is dated ${date(entry)}, which is in the future, so later migrations could be skipped. Correct your computer's clock first. ${REGENERATE}`,
      );
    }
    latest = later(latest, entry);
  }
  return problems;
}

function findRepeatedMigrations({ current }: Comparison): string[] {
  const repeated = current.filter((entry, position) => isRepeated(current, entry, position));
  return [...new Set(repeated.map(({ tag }) => tag))].map(
    (name) =>
      `${name} is in the index more than once, so new databases would apply it again and fail. Keep only its first entry.`,
  );
}

/** Only for new migrations: `findChangedMigrations` covers the files of those on the base. */
function findMissingFiles({ base, current, sqlFiles }: Comparison): string[] {
  return current
    .filter((entry, position) => !isRepeated(current, entry, position))
    .filter(({ tag }) => !includes(base, tag) && !sqlFiles.includes(tag))
    .map(
      ({ tag }) =>
        `${tag} is in the index, but its SQL file is missing, so the server couldn't start. Restore the file and commit it. If you removed it on purpose, delete its snapshot and index entry too.`,
    );
}

function findUnlistedFiles({ base, current, sqlFiles }: Comparison): string[] {
  return sqlFiles
    .filter((name) => !includes(current, name) && !includes(base, name))
    .map(
      (name) =>
        `${name}.sql isn't in Drizzle's index, so no database would ever get it. Delete it. If the tables still need its changes, run "pnpm db:generate" again.`,
    );
}

/** Whether an earlier entry has the same name. */
function isRepeated(entries: MigrationEntry[], { tag }: MigrationEntry, position: number): boolean {
  return entries.findIndex((entry) => entry.tag === tag) < position;
}

function includes(entries: MigrationEntry[], name: string): boolean {
  return entries.some(({ tag }) => tag === name);
}

function later(a: MigrationEntry | undefined, b: MigrationEntry): MigrationEntry {
  return a && a.when >= b.when ? a : b;
}

function date({ when }: MigrationEntry): string {
  return new Date(when).toISOString();
}
