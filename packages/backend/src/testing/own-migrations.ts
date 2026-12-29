import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMigrations, type Database } from '../database/database.ts';
import { readIndex } from '../database/migration-index.ts';
import { writeMigrationIndex } from './sample-migrations.ts';

/** Where our own migrations are. */
export const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url));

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
