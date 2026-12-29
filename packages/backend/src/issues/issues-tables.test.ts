import { afterAll, expect, test } from 'vitest';
import { applyMigrations, openDatabase } from '../database/database.ts';
import { applyMigrationsBefore, MIGRATIONS } from '../testing/sample-migrations.ts';
import { useTestDatabase } from '../testing/test-database.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
afterAll(() => database.$client.end());

test('issues from before descriptions had versions start with the first one', async () => {
  await applyMigrationsBefore(database, '0007_issue_description_versions');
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
  await applyMigrations(database, MIGRATIONS);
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
