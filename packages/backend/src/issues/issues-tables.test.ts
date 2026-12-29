import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, expect, test } from 'vitest';
import { applyMigrations, openDatabase } from '../database/database.ts';
import { readIndex } from '../database/migration-index.ts';
import { writeMigrationIndex } from '../testing/sample-migrations.ts';
import { useTestDatabase } from '../testing/test-database.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
afterAll(() => database.$client.end());

test('issues from before descriptions had versions start with the first one', async () => {
  const all = fileURLToPath(new URL('../../migrations', import.meta.url));
  const older = await mkdtemp(join(tmpdir(), 'sisyphus-migrations-'));
  try {
    await cp(all, older, { recursive: true });
    const entries = await readIndex(all);
    const added = entries.findIndex(({ tag }) => tag === '0007_issue_description_versions');
    await writeMigrationIndex(older, entries.slice(0, added));
    await applyMigrations(database, older);
  } finally {
    await rm(older, { recursive: true });
  }
  await database.$client.query(`
    insert into account (id, name, email, email_verified, created_at, updated_at)
      values ('ada', 'Ada', 'ada@example.com', false, now(), now());
    insert into project (id, name, color, prefix, created_at) values ('p', 'Boulder', 'blue', 'SIS', now());
    insert into status (id, project_id, name, category, color, position)
      values ('s', 'p', 'To do', 'not_started', 'gray', 0);
    insert into issue (id, project_id, number, title, description, status_id, priority, created_by,
        position, created_at, updated_at)
      values ('i', 'p', 1, 'Push', '', 's', 'none', 'ada', 0, '2026-12-01T00:00:00Z', now());
  `);
  await applyMigrations(database, all);
  const { rows } = await database.$client.query(
    'select description_version, description_changed_at, description_changed_by from issue',
  );
  expect(rows).toEqual([
    {
      description_version: 1,
      description_changed_at: new Date('2026-12-01T00:00:00Z'),
      description_changed_by: 'ada',
    },
  ]);
});
