import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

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

/** Applies the migrations that this database doesn't have yet. */
export async function applyMigrations(database: Database, folder: string): Promise<void> {
  await migrate(database, { migrationsFolder: folder });
}
