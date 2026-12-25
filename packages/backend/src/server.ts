import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createAdaptorServer } from '@hono/node-server';
import { createApp } from './app.ts';
import type { Config } from './config/config.ts';
import { applyMigrations, openDatabase, pingDatabase } from './database/database.ts';

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));

export interface Server {
  close: () => Promise<void>;
}

/** Prepares the database, then starts accepting requests. */
export async function startServer(
  config: Config,
  migrationsFolder = MIGRATIONS_FOLDER,
): Promise<Server> {
  const database = openDatabase(config.databaseUrl);
  try {
    await pingDatabase(database).catch((error: unknown) => {
      throw new Error("Can't connect to the database in DATABASE_URL", { cause: error });
    });
    await applyMigrations(database, migrationsFolder).catch((error: unknown) => {
      throw new Error("Can't apply the database migrations", { cause: error });
    });

    const server = createAdaptorServer({ fetch: createApp(database).fetch });
    server.listen(config.port);
    await once(server, 'listening');

    return {
      close: async () => {
        server.close();
        await once(server, 'close');
        await database.$client.end();
      },
    };
  } catch (error) {
    await database.$client.end();
    throw error;
  }
}
