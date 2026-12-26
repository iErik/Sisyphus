import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { writeMigrations } from '../testing/sample-migrations.ts';

const COMMAND = fileURLToPath(new URL('check-migrations.ts', import.meta.url));
const MINUTE = 60_000;

// Only these variables, so that neither this computer's Git settings nor a Git hook that runs the
// tests can affect them.
const ENVIRONMENT = {
  PATH: process.env.PATH,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: devNull,
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
};

const start = Date.now() - 1000 * MINUTE;
const first = { tag: '0000_first', when: start };
const second = { tag: '0001_second', when: start + 20 };
const added = { tag: '0002_added', when: start + 30 };
const early = { tag: '0002_early', when: start + 10 };

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'sisyphus-migrations-'));
  git('init', '--quiet');
});

afterEach(async () => {
  await rm(folder, { recursive: true });
});

function git(...args: string[]): void {
  execFileSync('git', args, { cwd: folder, env: ENVIRONMENT, stdio: 'pipe' });
}

function commit(): void {
  git('add', '--all');
  git('commit', '--quiet', '--allow-empty', '--message', 'Base');
}

/** Runs the command, and gives its exit code and what it printed. */
function check(...base: string[]) {
  const args = [COMMAND, ...base, folder];
  const { status, stdout, stderr } = spawnSync(process.execPath, args, {
    env: ENVIRONMENT,
    encoding: 'utf8',
  });
  return { status, output: stdout + stderr };
}

function expectProblems(...expected: RegExp[]): void {
  const { status, output } = check('HEAD');
  const problems = output.split('\n- ').slice(1);
  expect(problems).toHaveLength(expected.length);
  for (const [position, problem] of expected.entries()) expect(problems[position]).toMatch(problem);
  expect(status).toBe(1);
}

const passes = { status: 0, output: 'The migrations fit those on HEAD.\n' };

test('accepts the first migrations', async () => {
  commit();
  await writeMigrations(folder, [first, second]);
  expect(check('HEAD')).toEqual(passes);
});

test('accepts new migrations in the right order, up to a few minutes ahead', async () => {
  await writeMigrations(folder, [first, second]);
  commit();
  await writeMigrations(folder, [first, second, added, { tag: '0003_ahead', when: Date.now() + 4 * MINUTE }]);
  expect(check('HEAD')).toEqual(passes);
});

test('accepts a changed snapshot', async () => {
  await writeMigrations(folder, [first]);
  await writeFile(join(folder, 'meta/0000_snapshot.json'), '{}');
  commit();
  await writeFile(join(folder, 'meta/0000_snapshot.json'), '{"version":"8"}');
  expect(check('HEAD')).toEqual(passes);
});

const tooEarly = /^0002_early is dated \S+Z, which isn't later than 0001_second .* run "pnpm db:generate" again\./;

test.each([
  ['dated earlier', [first, second, early], [tooEarly]],
  [
    'dated earlier, with the index sorted',
    [first, early, second],
    [/^0001_second .* index entry was changed or moved\. Restore it\./, tooEarly],
  ],
  ['with the same date', [first, second, { ...early, when: second.when }], [tooEarly]],
  [
    'out of order with another new one',
    [first, second, { tag: '0002_later', when: start + 40 }, { tag: '0003_new', when: start + 35 }],
    [/^0003_new .* isn't later than 0002_later/],
  ],
  [
    'in the future',
    [first, second, { ...added, when: Date.now() + 10 * MINUTE }],
    [/^0002_added .* in the future.* Correct your computer's clock first\. Delete .* again\./],
  ],
  [
    'listed before one from the base',
    [first, added, second],
    [/^0001_second .* changed or moved/, /^0002_added is listed in the index before a migration from the base.* again\./],
  ],
])('refuses a new migration %s', async (_, migrations, expected) => {
  await writeMigrations(folder, [first, second]);
  commit();
  await writeMigrations(folder, migrations);
  expectProblems(...expected);
});

test('refuses a SQL file that is not in the index', async () => {
  await writeMigrations(folder, [first]);
  commit();
  await writeFile(join(folder, '0001_stray.sql'), 'select 1;');
  expectProblems(/^0001_stray\.sql isn't in Drizzle's index.* Delete it\./);
});

test.each([
  ['from the base', [first, second, second], /^0001_second is in the index more than once/],
  ['that is new', [first, second, added, { ...added, when: start + 40 }], /^0002_added is in the index more than once/],
  ['that is new, with the same date', [first, second, added, added], /^0002_added is in the index more than once/],
])('refuses a migration listed twice, %s', async (_, migrations, expected) => {
  await writeMigrations(folder, [first, second]);
  commit();
  await writeMigrations(folder, migrations);
  expectProblems(expected);
});

test('refuses a new migration without its SQL file', async () => {
  await writeMigrations(folder, [first]);
  commit();
  await writeMigrations(folder, [first, second]);
  await rm(join(folder, '0001_second.sql'));
  expectProblems(/^0001_second is in the index, but its SQL file is missing.* Restore the file/);
});

test('lists every changed or deleted migration', async () => {
  const third = { tag: '0002_third', when: start + 25 };
  const fourth = { tag: '0003_fourth', when: start + 26 };
  await writeMigrations(folder, [first, second, third, fourth]);
  commit();
  await writeMigrations(folder, [{ ...first, sql: 'select 1;' }, second, { ...third, when: start + 27 }]);
  await rm(join(folder, '0001_second.sql'));
  expectProblems(
    /^0003_fourth is on the base, but not in the index here\..* restore the migration/,
    /^0000_first .* SQL file was changed or deleted\. Restore it\..* add a new migration\./,
    /^0001_second .* SQL file was changed or deleted/,
    /^0002_third .* index entry was changed or moved/,
  );
});

test("refuses to change the order of the base's migrations", async () => {
  await writeMigrations(folder, [first, second]);
  commit();
  const indexFile = join(folder, 'meta/_journal.json');
  const entries = [first, second].map((migration, idx) => ({ idx, version: '7', ...migration, breakpoints: true }));
  await writeFile(indexFile, JSON.stringify({ entries: entries.reverse() }));
  expectProblems(/^0000_first .* moved/, /^0001_second .* moved/);
});

test.each([
  ['that does not exist', 'missing', "Git can't find that commit"],
  ['without an index next to its migrations', 'HEAD~1', '_journal.json'],
  ['with an index that is not valid', 'HEAD', "isn't a valid migration index"],
])('fails for a base %s', async (_, base, reason) => {
  await writeFile(join(folder, '0000_first.sql'), 'select 1;');
  commit();
  await mkdir(join(folder, 'meta'));
  await writeFile(join(folder, 'meta/_journal.json'), '<<<<<<<');
  commit();
  await writeMigrations(folder, [first]);
  const { status, output } = check(base);
  expect(output).toContain(reason);
  expect(status).toBe(1);
});
