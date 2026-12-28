import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type SampleMigration, writeMigrations } from '../testing/sample-migrations.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { applyMigrations, type Database, openDatabase } from './database.ts';

const { url } = useTestDatabase();
let database: Database;
let folder: string;

beforeEach(async () => {
  vi.restoreAllMocks();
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

async function applyInDevelopment(...migrations: SampleMigration[]): Promise<void> {
  await writeMigrations(folder, migrations);
  await applyMigrations(database, folder, { isDevelopment: true });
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
  const warn = vi.spyOn(console, 'warn');

  for (const start of [apply, applyInDevelopment]) {
    await expect(start(...migrations)).rejects.toThrow(`This database would never get ${skipped}, because`);
  }
  expect(warn).not.toHaveBeenCalled();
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

const fourth = { tag: 'fourth', when: 40 };

test.each([
  ['newer', [first, second], [first]],
  ['older than the last known one', [first, second, third], [first, third]],
  ['older, next to one it would apply', [first, second, third], [first, third, fourth]],
  ['newer, next to one it would skip', [first, third], [first, second]],
  ['dated like one it knows', [first, second, { tag: 'same', when: 20 }], [first, second]],
])('changes nothing when the database has an unknown migration that is %s', async (_, applied, known) => {
  await apply(...applied);
  const [tables, records] = [await readTables(), await readRecords()];

  await expect(apply(...known)).rejects.toThrow('A newer version of Sisyphus has already changed this database.');
  expect(await readTables()).toEqual(tables);
  expect(await readRecords()).toEqual(records);
});

test('in development, warns about an unknown migration and applies its own', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await apply(first, second);
  await applyInDevelopment(first, third);
  expect(warn).toHaveBeenCalledOnce();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("migrations that this branch doesn't have"));
  expect(await readTables()).toEqual(['first', 'second', 'third']);
});

test('in development, still refuses to skip a migration when another one is unknown', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await apply(first, third);
  await expect(applyInDevelopment(first, second)).rejects.toThrow('This database would never get second, because');
  expect(warn).toHaveBeenCalledOnce();
  expect(await readTables()).toEqual(['first', 'third']);
});

test('knows a migration by its date, even if its SQL changed', async () => {
  await apply(first, second);
  await apply(first, { ...second, sql: '-- Something else' });
  expect(await readRecords()).toHaveLength(2);
});

test('accepts a database that recorded the same migration twice', async () => {
  await apply(first);
  await database.$client.query(
    'insert into drizzle.__drizzle_migrations (hash, created_at) select hash, created_at from drizzle.__drizzle_migrations',
  );
  await apply(first, second);
  expect(await readTables()).toEqual(['first', 'second']);
});
