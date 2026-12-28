import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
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

const HERE = 'database = (select oid from pg_database where datname = current_database())';
/** What PostgreSQL calls the locks on the gate, and the one that servers take turns with. */
const LOCK_TYPES = { gate: 'relation', server: 'advisory' };

/** Counts the servers in this database that wait for the gate, and for another server. */
async function countWaiting(): Promise<{ gate: number; server: number }> {
  const { rows } = await database.$client.query<{ type: string }>(
    `select locktype as type from pg_locks where not granted and ${HERE}`,
  );
  const count = (type: string) => rows.filter((row) => row.type === type).length;
  return { gate: count(LOCK_TYPES.gate), server: count(LOCK_TYPES.server) };
}

/** Ends the connection of whoever waits for the gate, or for another server. */
async function disconnectWaiter(waitingFor: 'gate' | 'server'): Promise<void> {
  await database.$client.query(
    `select pg_terminate_backend(pid) from pg_locks where not granted and locktype = $1 and ${HERE}`,
    [LOCK_TYPES[waitingFor]],
  );
}

const waitFor = (state: { gate: number; server: number }) =>
  vi.waitFor(async () => {
    expect(await countWaiting()).toEqual(state);
  }, 10_000);

async function expectNoLock(): Promise<void> {
  // Right away, because the next server may start at any moment.
  const { rowCount } = await database.$client.query(
    `select from pg_locks where locktype = $1 and ${HERE}`,
    [LOCK_TYPES.server],
  );
  expect(rowCount).toBe(0);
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
  // Even without migrations, this would create the table that Drizzle keeps them in.
  if (applied.length > 0) await start(...applied);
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

  await disconnectWaiter('gate');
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
  await disconnectWaiter('server');
  await lost;
  await openGate?.();
  await holder;
  expect(await readDates()).toEqual([10, 20]);
});

test.each([
  // The holder applies the first list, and the waiting server knows the second one.
  ["doesn't know", [first, second, third], [first, second], 'A newer version of Sisyphus has already changed this database.'],
  [
    'would skip',
    [first, { ...second, when: 30 }],
    [first, { tag: 'between', when: 25 }, third],
    'This database would never get between, because',
  ],
])('a waiting server notices a migration that it %s, applied in the meantime', async (_, applied, known, message) => {
  captureLog();
  await closeGate();
  const holder = start(...applied);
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
  // PostgreSQL may take a while to end a connection, so this holds that back.
  const closing: pg.Client[] = [];
  const end = vi.spyOn(pg.Client.prototype, 'end').mockImplementation(function (this: pg.Client) {
    closing.push(this);
  });
  try {
    await expect(applyMigrations(database, folder)).rejects.toThrow(message);
    await expectNoLock();
    expect(closing).toHaveLength(1);
  } finally {
    end.mockRestore();
    await Promise.all(closing.map((client) => client.end()));
  }
  await start(first, second, third);
  expect(log).not.toHaveBeenCalled();
});

test('needs only one connection, and leaves the pool usable', async () => {
  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 3000 });
  onTestFinished(() => pool.end());
  await writeMigrations(folder, [first, second]);
  await applyMigrations(drizzle(pool), folder);
  await expectNoLock();
  expect((await pool.query('select id from gate')).rows).toEqual([{ id: 1 }]);
});
