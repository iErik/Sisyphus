import { afterAll, expect, test } from 'vitest';
import { applyMigrations, openDatabase } from '../database/database.ts';
import { applyMigrationsBefore, MIGRATIONS } from '../testing/sample-migrations.ts';
import { useTestDatabase } from '../testing/test-database.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);
afterAll(() => database.$client.end());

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
