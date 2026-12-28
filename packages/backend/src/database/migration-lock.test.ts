import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type SampleMigration, writeMigrations } from '../testing/sample-migrations.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { applyMigrations, type Database, openDatabase } from './database.ts';

// Every step waits for a state in the database, which can take a while on a busy computer.
vi.setConfig({ testTimeout: 30_000 });

const { url } = useTestDatabase();
let database: Database;
let folder: string;
let openGate: (() => Promise<void>) | undefined;

const first = { tag: 'first', when: 10 };
// It would succeed any number of times, and waits while a test keeps the gate closed.
const second = { tag: 'second', when: 20, sql: 'insert into gate values (1);' };
const third = { tag: 'third', when: 30 };

beforeEach(async () => {
  database = openDatabase(url);
  folder = await mkdtemp(join(tmpdir(), 'sisyphus-migrations-'));
  await database.$client.query('create table gate (id int)');
});

afterEach(async () => {
  vi.restoreAllMocks();
  // Still closed after a test that failed.
  await openGate?.();
  await database.$client.query('drop schema if exists drizzle cascade');
  await database.$client.query('drop schema public cascade; create schema public');
  await database.$client.end();
  await rm(folder, { recursive: true });
});

/** Does what a server does when it starts, with connections of its own. */
async function start(...migrations: SampleMigration[]): Promise<void> {
  const own = await mkdtemp(join(folder, 'server-'));
  await writeMigrations(own, migrations);
  const connections = openDatabase(url);
  try {
    await applyMigrations(connections, own);
  } finally {
    await connections.$client.end();
  }
}

/** Keeps the second migration waiting, until `openGate`. */
async function closeGate(): Promise<void> {
  const client = await database.$client.connect();
  await client.query('begin; lock table gate');
  openGate = async () => {
    openGate = undefined;
    await client.query('commit');
    client.release();
  };
}

/** Counts the servers in this database that wait for the gate, and for another server. */
async function countWaiting(): Promise<{ gate: number; server: number }> {
  const { rows } = await database.$client.query<{ type: string }>(
    `select locktype as type from pg_locks where not granted
     and database = (select oid from pg_database where datname = current_database())`,
  );
  const count = (type: string) => rows.filter((row) => row.type === type).length;
  return { gate: count('relation'), server: count('advisory') };
}

/** Ends the connection of whoever waits for the gate (`relation`) or for another server (`advisory`). */
async function disconnect(type: 'relation' | 'advisory'): Promise<void> {
  await database.$client.query(
    `select pg_terminate_backend(pid) from pg_locks where not granted and locktype = $1
     and database = (select oid from pg_database where datname = current_database())`,
    [type],
  );
}

const LONG = { timeout: 10_000 };
const waitFor = (state: { gate: number; server: number }) =>
  vi.waitFor(async () => {
    expect(await countWaiting()).toEqual(state);
  }, LONG);

async function expectNoLock(): Promise<void> {
  // PostgreSQL ends a connection a moment after the server has closed it.
  await vi.waitFor(async () => {
    const { rowCount } = await database.$client.query(
      `select from pg_locks where locktype = 'advisory'
       and database = (select oid from pg_database where datname = current_database())`,
    );
    expect(rowCount).toBe(0);
  }, LONG);
}

const readGate = async () => {
  const { rows } = await database.$client.query<{ id: number }>('select id from gate');
  return rows;
};
const readDates = async () => {
  const { rows } = await database.$client.query<{ created_at: string }>(
    'select created_at from drizzle.__drizzle_migrations order by id',
  );
  return rows.map(({ created_at }) => Number(created_at));
};
const captureLog = () => vi.spyOn(console, 'log').mockImplementation(() => undefined);
const WAITING = ['Another Sisyphus server is preparing this database. Waiting for it to finish.'];

test.each([
  ['a new database', []],
  ['a database that has some migrations', [first]],
])('servers that start together on %s apply each migration once', async (_, applied) => {
  const log = captureLog();
  await start(...applied);
  await closeGate();
  const servers = [1, 2, 3, 4].map(() => start(first, second, third));
  await waitFor({ gate: 1, server: 3 });
  expect(log.mock.calls).toEqual([WAITING, WAITING, WAITING]);

  await openGate?.();
  await Promise.all(servers);
  expect(await readDates()).toEqual([10, 20, 30]);
  expect(await readGate()).toEqual([{ id: 1 }]);
  expect(log).toHaveBeenCalledTimes(3);
  await expectNoLock();
});

test('a waiting server finishes when the one before it loses its connection halfway', async () => {
  captureLog();
  await closeGate();
  // Checked right away, so that its failure is never unexpected.
  const lost = expect(start(first, second, third)).rejects.toThrow();
  await waitFor({ gate: 1, server: 0 });
  const next = start(first, second, third);
  await waitFor({ gate: 1, server: 1 });

  await disconnect('relation');
  await lost;
  await waitFor({ gate: 1, server: 0 });
  await openGate?.();
  await next;
  expect(await readDates()).toEqual([10, 20, 30]);
  expect(await readGate()).toEqual([{ id: 1 }]);
});

test('a waiting server that loses its connection fails, without disturbing the one it waits for', async () => {
  captureLog();
  await closeGate();
  const holder = start(first, second);
  await waitFor({ gate: 1, server: 0 });
  const lost = expect(start(first, second)).rejects.toThrow();
  await waitFor({ gate: 1, server: 1 });
  await disconnect('advisory');
  await lost;
  await openGate?.();
  await holder;
  expect(await readDates()).toEqual([10, 20]);
});

test.each([
  ["doesn't know", [first, second], 'A newer version of Sisyphus has already changed this database.'],
  ['would skip', [first, { tag: 'between', when: 25 }, third], 'This database would never get between, because'],
])('a waiting server notices a migration that it %s, applied in the meantime', async (_, known, message) => {
  captureLog();
  await closeGate();
  // The skipped one needs a database where nothing is unknown.
  const other = message.includes('newer') ? [first, second, third] : [first, { ...second, when: 30 }];
  const holder = start(...other);
  await waitFor({ gate: 1, server: 0 });
  const refused = expect(start(...known)).rejects.toThrow(message);
  await waitFor({ gate: 1, server: 1 });
  await openGate?.();
  await holder;
  await refused;
  await expectNoLock();
});

test.each<[string, SampleMigration[], string]>([
  ['check', [third], 'A newer version'],
  ['migration', [first, second, { tag: 'broken', when: 40, sql: 'not sql;' }], 'Failed query'],
])('leaves no lock behind after a failed %s, while the pool stays open', async (_, migrations, message) => {
  const log = captureLog();
  await start(first, second);
  await writeMigrations(folder, migrations);
  await expect(applyMigrations(database, folder)).rejects.toThrow(message);
  await expectNoLock();
  await start(first, second, third);
  expect(log).not.toHaveBeenCalled();
});

test('needs only one connection, and leaves the pool usable', async () => {
  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 3000 });
  await writeMigrations(folder, [first, second]);
  await applyMigrations(drizzle(pool), folder);
  await expectNoLock();
  expect((await pool.query('select id from gate')).rows).toEqual([{ id: 1 }]);
  await pool.end();
});
