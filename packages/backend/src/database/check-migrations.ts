// Compares this branch's migrations with those of another commit: `pnpm db:check <base>`.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findProblems } from './compare-migrations.ts';
import { INDEX_FILE, type MigrationEntry, parseIndex, readIndex } from './migration-index.ts';

// Tests pass a folder of their own.
const [base, folder = fileURLToPath(new URL('../../migrations', import.meta.url))] =
  process.argv.slice(2);

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: 'pipe' });
}

function findCommit(name: string): string {
  try {
    return git('rev-parse', '--verify', '--end-of-options', `${name}^{commit}`).trim();
  } catch (error) {
    throw new Error("Git can't find that commit. You may need to fetch it first.", { cause: error });
  }
}

function readBaseIndex(commit: string): MigrationEntry[] {
  // Without any files, the base has no migrations yet. Files without an index are an error.
  if (!git('ls-tree', '--name-only', commit, './')) return [];
  return parseIndex(git('show', `${commit}:./${INDEX_FILE}`));
}

/** Git compares the files, so that its settings for line endings apply. */
function findChangedFiles(commit: string): string[] {
  const options = ['--name-only', '--no-renames', '--relative', '-z'];
  return git('diff', ...options, commit, '--', './*.sql').split('\0');
}

function sqlNames(files: string[]): string[] {
  return files.filter((file) => file.endsWith('.sql')).map((file) => file.slice(0, -'.sql'.length));
}

try {
  if (!base) throw new Error('Say which commit to compare with: pnpm db:check <base>');
  const commit = findCommit(base);
  const problems = findProblems({
    base: readBaseIndex(commit),
    current: existsSync(join(folder, INDEX_FILE)) ? await readIndex(folder) : [],
    sqlFiles: sqlNames(await readdir(folder)),
    changedSqlFiles: sqlNames(findChangedFiles(commit)),
    now: Date.now(),
  });
  if (problems.length > 0) {
    console.error([`The migrations don't fit those on ${base}:`, ...problems].join('\n- '));
    process.exitCode = 1;
  } else {
    console.log(`The migrations fit those on ${base}.`);
  }
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  console.error(`Can't check the migrations. ${reason}`);
  process.exitCode = 1;
}
