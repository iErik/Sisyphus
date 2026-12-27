import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { readIndex } from './migration-index.ts';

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

/**
 * Applies the migrations that this database doesn't have yet. If Drizzle would skip one of them, this
 * fails before changing anything.
 */
export async function applyMigrations(database: Database, folder: string): Promise<void> {
  const skipped = await findSkippedMigrations(database, folder);
  if (skipped.length > 0) {
    throw new Error(
      `This database would never get ${skipped.join(', ')}, because it already has a later migration. ` +
        'Nothing was changed. See "Change the database tables" in the README.',
    );
  }
  await migrate(database, { migrationsFolder: folder });
}

/** Drizzle ignores migrations that aren't dated later than the last one the database has. */
async function findSkippedMigrations(database: Database, folder: string): Promise<string[]> {
  const table = await database.$client.query<{ exists: boolean }>(
    "select to_regclass('drizzle.__drizzle_migrations') is not null as exists",
  );
  if (!table.rows[0]?.exists) return [];
  const { rows } = await database.$client.query<{ hash: string; created_at: string }>(
    'select hash, created_at from drizzle.__drizzle_migrations',
  );
  const applied = rows.map(({ hash, created_at }) => ({ hash, when: Number(created_at) }));
  const last = Math.max(...applied.map(({ when }) => when));

  // Drizzle reads the files in the order of its index, but leaves out their names.
  const files = readMigrationFiles({ migrationsFolder: folder });
  const entries = await readIndex(folder);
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
