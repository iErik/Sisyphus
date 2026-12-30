import { afterAll, afterEach, expect, test } from 'vitest';
import { applyMigrations, openDatabase } from '../database/database.ts';
import { applyMigrationsBefore, MIGRATIONS } from '../testing/own-migrations.ts';
import { useTestDatabase } from '../testing/test-database.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
afterAll(() => database.$client.end());
afterEach(() => database.$client.query('drop schema public cascade; create schema public; drop schema if exists drizzle cascade'));

test('clay statuses from before become red, and the others keep their color', async () => {
  const kept = ['gray', 'blue', 'green', 'yellow', 'orange', 'pink', 'purple'];
  await applyMigrationsBefore(database, '0008_status_color_red');
  await database.$client.query(
    "insert into project (id, name, color, prefix, created_at) values ('p', 'Boulder', 'blue', 'SIS', now())",
  );
  await database.$client.query(
    `insert into status (id, project_id, name, category, color, position)
      select color, 'p', color, 'active', color::status_color, place
      from unnest($1::text[]) with ordinality as old (color, place)`,
    [[...kept, 'clay']],
  );
  await applyMigrations(database, MIGRATIONS);
  const { rows } = await database.$client.query('select name, color from status order by position');
  expect(rows).toEqual([
    ...kept.map((color) => ({ name: color, color })),
    { name: 'clay', color: 'red' },
  ]);
});

test('the first status of every project from before becomes its Backlog, whatever its name', async () => {
  await applyMigrationsBefore(database, '0010_backlog');
  await database.$client.query(`
    insert into project (id, name, color, prefix, created_at)
      values ('p', 'Boulder', 'blue', 'SIS', now()), ('q', 'Kitchen', 'blue', 'KIT', now());
    insert into status (id, project_id, name, category, color, position) values
      ('a', 'p', 'Backlog', 'not_started', 'gray', 1), ('b', 'p', 'Ideas', 'not_started', 'gray', 0),
      ('d', 'q', 'To do', 'not_started', 'gray', 0), ('c', 'q', 'Later', 'not_started', 'gray', 0);
  `);
  await applyMigrations(database, MIGRATIONS);
  const { rows } = await database.$client.query('select id from status where is_backlog order by id');
  expect(rows).toEqual([{ id: 'b' }, { id: 'c' }]);
  await expect(database.$client.query("update status set is_backlog = true where id = 'a'")).rejects.toThrow('unique');
});
