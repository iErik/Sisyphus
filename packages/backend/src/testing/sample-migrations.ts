import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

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
  await mkdir(join(folder, 'meta'), { recursive: true });
  await writeFile(
    join(folder, 'meta/_journal.json'),
    JSON.stringify({ version: '7', dialect: 'postgresql', entries }),
  );
  for (const { tag, sql = `create table "${tag}" (id int);\n` } of migrations) {
    await writeFile(join(folder, `${tag}.sql`), sql);
  }
}
