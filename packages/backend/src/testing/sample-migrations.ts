import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { INDEX_FILE, type MigrationEntry } from '../database/migration-index.ts';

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
