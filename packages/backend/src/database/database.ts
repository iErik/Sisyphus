import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { type MigrationEntry, readIndex } from './migration-index.ts';

export type Database = NodePgDatabase & { $client: pg.Pool };

/** Queries that are saved together, or not at all. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Opens a pool of connections. They are made when first needed, so this doesn't fail by itself. */
export function openDatabase(url: string): Database {
  const pool = new pg.Pool({ connectionString: url, connectionTimeoutMillis: 3000 });
  // Without a listener, losing an idle connection would stop the whole server.
  pool.on('error', (error) => {
    console.error(`Lost a database connection: ${error.message}`);
  });
  return drizzle(pool);
}

/**
 * Runs a query that fails if the database doesn't answer within 2 seconds. It then closes the
 * connection that it waited for.
 */
export async function queryWithTimeLimit<Row extends pg.QueryResultRow>(
  database: Database,
  text: string,
  values: unknown[] = [],
): Promise<Row[]> {
  // The types leave out this option, which pg supports for single queries.
  const query: pg.QueryConfig & { query_timeout: number } = { text, values, query_timeout: 2000 };
  const { rows } = await database.$client.query<Row>(query);
  return rows;
}

/** Fails if the database doesn't answer within a few seconds. */
export async function pingDatabase(database: Database): Promise<void> {
  await queryWithTimeLimit(database, 'select 1');
}

/** Like `pingDatabase`, with an error for whoever starts Sisyphus. */
export async function requireConnection(database: Database): Promise<void> {
  await pingDatabase(database).catch((error: unknown) => {
    throw new Error("Can't connect to the database in DATABASE_URL", { cause: error });
  });
}

/** What Drizzle records about each migration that it applied. It leaves out the name. */
interface AppliedMigration {
  hash: string;
  when: number;
}

// Every version has to use the same number, so never change it.
const MIGRATIONS_LOCK = 8_300_107;

/**
 * Applies the migrations that this database doesn't have yet. It fails before changing anything if the
 * database has one that this version doesn't know, or if Drizzle would skip one. In development, where
 * branches often share a database, an unknown one is only a warning.
 *
 * Servers that start at the same time take turns, so each makes the checks after the one before it is
 * done. One connection does everything: losing it stops the migrations and ends the lock together.
 */
export async function applyMigrations(
  database: Database,
  folder: string,
  { isDevelopment = false } = {},
): Promise<void> {
  const connection = await database.$client.connect();
  // Without a listener, losing the connection would stop the whole process. The next query fails anyway.
  connection.on('error', () => undefined);
  try {
    await takeTurn(connection);
    try {
      await checkAndMigrate(connection, folder, isDevelopment);
    } finally {
      // Waits for this, so that a server that starts right afterwards doesn't have to wait.
      await connection.query('select pg_advisory_unlock($1)', [MIGRATIONS_LOCK]).catch(() => undefined);
    }
  } finally {
    // Closes it instead of giving it back, so that the lock ends even if that failed.
    connection.release(true);
  }
}

/** Waits for as long as it takes. If a server dies, PostgreSQL ends its lock. */
async function takeTurn(connection: pg.PoolClient): Promise<void> {
  const { rows } = await connection.query<{ taken: boolean }>(
    'select pg_try_advisory_lock($1) as taken',
    [MIGRATIONS_LOCK],
  );
  if (rows[0]?.taken) return;
  console.log('Another Sisyphus server is preparing this database. Waiting for it to finish.');
  await connection.query('select pg_advisory_lock($1)', [MIGRATIONS_LOCK]);
}

async function checkAndMigrate(
  connection: pg.PoolClient,
  folder: string,
  isDevelopment: boolean,
): Promise<void> {
  const applied = await readAppliedMigrations(connection);
  const entries = await readIndex(folder);

  if (hasUnknownMigration(applied, entries)) {
    if (!isDevelopment) {
      throw new Error(
        'A newer version of Sisyphus has already changed this database. Nothing was changed now. ' +
          'Use the newer version again, or restore a backup from before the update.',
      );
    }
    console.warn(
      "This database has migrations that this branch doesn't have, probably from another branch. " +
        'Something could fail. To avoid this, give this worktree a database of its own, as the README describes.',
    );
  }
  const skipped = findSkippedMigrations(applied, entries, folder);
  if (skipped.length > 0) {
    throw new Error(
      `This database would never get ${skipped.join(', ')}, because it already has a later migration. ` +
        'Nothing was changed. See "Change the database tables" in the README.',
    );
  }
  await migrate(drizzle(connection), { migrationsFolder: folder });
}

async function readAppliedMigrations(connection: pg.PoolClient): Promise<AppliedMigration[]> {
  const table = await connection.query<{ exists: boolean }>(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as exists",
  );
  if (!table.rows[0]?.exists) return [];
  const { rows } = await connection.query<{ hash: string; created_at: string }>(
    'select hash, created_at from drizzle.__drizzle_migrations',
  );
  return rows.map(({ hash, created_at }) => ({ hash, when: Number(created_at) }));
}

/** Goes by the date, because the SQL may have changed. More than one migration can share a date. */
function hasUnknownMigration(applied: AppliedMigration[], entries: MigrationEntry[]): boolean {
  return applied.some(({ when }) => {
    const sameDate = applied.filter((migration) => migration.when === when);
    // Counts a migration that was recorded twice only once.
    const hashes = new Set(sameDate.map(({ hash }) => hash));
    return hashes.size > entries.filter((entry) => entry.when === when).length;
  });
}

/** Drizzle ignores migrations that aren't dated later than the last one the database has. */
function findSkippedMigrations(
  applied: AppliedMigration[],
  entries: MigrationEntry[],
  folder: string,
): string[] {
  const last = Math.max(...applied.map(({ when }) => when));

  // Drizzle reads the files in the order of its index, but leaves out their names.
  const files = readMigrationFiles({ migrationsFolder: folder });
  return entries
    .filter(({ when }, position) => {
      if (when > last) return false;
      const sameDate = applied.filter((migration) => migration.when === when);
      // The date tells which ones are applied, unless more migrations share it than were applied.
      if (entries.filter((entry) => entry.when === when).length <= sameDate.length) return false;
      return !sameDate.some(({ hash }) => hash === files[position]?.hash);
    })
    .map(({ tag }) => tag);
}
