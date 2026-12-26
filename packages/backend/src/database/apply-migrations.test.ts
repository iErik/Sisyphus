import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { type SampleMigration, writeMigrations } from '../testing/sample-migrations.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { applyMigrations, type Database, openDatabase } from './database.ts';

const { url } = useTestDatabase();
let database: Database;
let folder: string;

beforeEach(async () => {
  database = openDatabase(url);
  folder = await mkdtemp(join(tmpdir(), 'sisyphus-migrations-'));
});

afterEach(async () => {
  await database.$client.query('drop schema if exists drizzle cascade');
  await database.$client.query('drop schema public cascade; create schema public');
  await database.$client.end();
  await rm(folder, { recursive: true });
});

async function apply(...migrations: SampleMigration[]): Promise<void> {
  await writeMigrations(folder, migrations);
  await applyMigrations(database, folder);
}

async function readTables(): Promise<string[]> {
  const { rows } = await database.$client.query<{ name: string }>(
    "select tablename as name from pg_tables where schemaname = 'public' order by name",
  );
  return rows.map(({ name }) => name);
}

async function readRecords(): Promise<unknown[]> {
  const { rows } = await database.$client.query<Record<string, unknown>>(
    'select * from drizzle.__drizzle_migrations order by id',
  );
  return rows;
}

const first = { tag: 'first', when: 10 };
const second = { tag: 'second', when: 20 };
const third = { tag: 'third', when: 30 };

test.each([
  ['dated earlier', [first, third, second], 'second'],
  ['dated earlier, with the index sorted', [first, second, third], 'second'],
  ['with the same date', [first, third, { tag: 'same', when: 30 }], 'same'],
  ['next to one it would apply', [first, second, third, { tag: 'fourth', when: 40 }], 'second'],
  ['more than once', [{ tag: 'zeroth', when: 5 }, first, second, third], 'zeroth, second'],
])('changes nothing when it would skip a migration %s', async (_, migrations, skipped) => {
  await apply(first, third);
  const records = await readRecords();

  await expect(apply(...migrations)).rejects.toThrow(`This database would never get ${skipped}, because`);
  expect(await readTables()).toEqual(['first', 'third']);
  expect(await readRecords()).toEqual(records);
});

test('applies everything to a new database, whatever the dates', async () => {
  const migrations = [first, third, second, { tag: 'same', when: 20 }];
  await apply(...migrations);
  expect(await readTables()).toEqual(['first', 'same', 'second', 'third']);
  await apply(...migrations);
  expect(await readRecords()).toHaveLength(4);
});

test('applies everything when an earlier start recorded nothing', async () => {
  await apply();
  await apply(first);
  expect(await readTables()).toEqual(['first']);
});

test('accepts a database with newer migrations than the code', async () => {
  await apply(first, second, third);
  await apply(first, second);
  expect(await readRecords()).toHaveLength(3);
});
