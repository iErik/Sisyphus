import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMigrations, type Database } from '../database/database.ts';
import { INDEX_FILE, readIndex, type MigrationEntry } from '../database/migration-index.ts';

/** Where our own migrations are. */
export const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url));

export interface SampleMigration {
  tag: string;
  when: number;
  sql?: string;
}

/** Writes migrations in the layout that Drizzle generates. By default, each creates a table. */
export async function writeMigrations(folder: string, migrations: SampleMigration[]): Promise<void> {
  const entries = migrations.map(({ tag, when }, idx) => ({
    idx,
    version: '7',
    when,
    tag,
    breakpoints: true,
  }));
  await writeMigrationIndex(folder, entries);
  for (const { tag, sql = `create table "${tag}" (id int);\n` } of migrations) {
    await writeFile(join(folder, `${tag}.sql`), sql);
  }
}

/** Writes the list of migrations that a folder has, and that a server then applies. */
export async function writeMigrationIndex(folder: string, entries: MigrationEntry[]): Promise<void> {
  await mkdir(join(folder, 'meta'), { recursive: true });
  await writeFile(
    join(folder, INDEX_FILE),
    JSON.stringify({ version: '7', dialect: 'postgresql', entries }),
  );
}

/** Applies our own migrations up to the one with this name, so that a test can add data from before it. */
export async function applyMigrationsBefore(database: Database, tag: string): Promise<void> {
  const older = await mkdtemp(join(tmpdir(), 'sisyphus-migrations-'));
  try {
    await cp(MIGRATIONS, older, { recursive: true });
    const entries = await readIndex(MIGRATIONS);
    const end = entries.findIndex((entry) => entry.tag === tag);
    if (end === -1) throw new Error(`There is no migration ${tag}`);
    await writeMigrationIndex(older, entries.slice(0, end));
    await applyMigrations(database, older);
  } finally {
    await rm(older, { recursive: true });
  }
}
