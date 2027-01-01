import { afterAll, afterEach, expect, test } from 'vitest';
import { applyMigrations, openDatabase } from '../database/database.ts';
import { applyMigrationsBefore, MIGRATIONS } from '../testing/own-migrations.ts';
import { useTestDatabase } from '../testing/test-database.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
afterAll(() => database.$client.end());
afterEach(() =>
  database.$client.query('drop schema public cascade; create schema public; drop schema if exists drizzle cascade'),
);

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

test('open issues from before cancellation tracking remember their status, and finished ones do not', async () => {
  await applyMigrationsBefore(database, '0011_issue_cancellation');
  await database.$client.query(`
    insert into project (id, name, color, prefix, created_at) values ('p', 'Boulder', 'blue', 'SIS', now());
    insert into status (id, project_id, name, category, color, position, is_backlog) values
      ('s-todo', 'p', 'To do', 'not_started', 'gray', 0, true),
      ('s-doing', 'p', 'In progress', 'active', 'yellow', 1, false),
      ('s-done', 'p', 'Done', 'done', 'green', 2, false),
      ('s-canceled', 'p', 'Canceled', 'canceled', 'red', 3, false);
    insert into issue (id, project_id, number, title, description, status_id, priority,
        position, created_at, updated_at, description_changed_at) values
      ('i1', 'p', 1, 'One', '', 's-todo', 'none', 0, now(), now(), now()),
      ('i2', 'p', 2, 'Two', '', 's-doing', 'none', 0, now(), now(), now()),
      ('i3', 'p', 3, 'Three', '', 's-done', 'none', 0, now(), now(), now()),
      ('i4', 'p', 4, 'Four', '', 's-canceled', 'none', 0, now(), now(), now());
  `);
  await applyMigrations(database, MIGRATIONS);
  const { rows } = await database.$client.query(
    'select id, last_open_status_id, cancellation_reason from issue order by number',
  );
  expect(rows).toEqual([
    { id: 'i1', last_open_status_id: 's-todo', cancellation_reason: null },
    { id: 'i2', last_open_status_id: 's-doing', cancellation_reason: null },
    { id: 'i3', last_open_status_id: null, cancellation_reason: null },
    { id: 'i4', last_open_status_id: null, cancellation_reason: null },
  ]);
});
