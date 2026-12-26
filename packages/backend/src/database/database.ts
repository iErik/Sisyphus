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

/** Fails if the database doesn't answer within a few seconds. */
export async function pingDatabase(database: Database): Promise<void> {
  // The types leave out this option, which pg supports for single queries.
  const query: pg.QueryConfig & { query_timeout: number } = {
    text: 'select 1',
    query_timeout: 2000,
  };
  await database.$client.query(query);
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
