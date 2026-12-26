import { randomUUID } from 'node:crypto';
import pg from 'pg';

// The server that `pnpm db:start` runs. It's fixed, so that tests never touch any other server.
const SERVER_URL = 'postgres://sisyphus:sisyphus@127.0.0.1:5433/sisyphus';

export interface TestDatabase {
  url: string;
  create: () => Promise<void>;
  drop: () => Promise<void>;
}

/** Names a new database for tests. Works outside Vitest too, so it leaves creating it to the caller. */
export function newTestDatabase(): TestDatabase {
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(SERVER_URL);
  url.pathname = name;
  return {
    url: url.href,
    create: () => runOnServer(`create database ${name}`),
    drop: () => runOnServer(`drop database if exists ${name} with (force)`),
  };
}

async function runOnServer(statement: string): Promise<void> {
  const client = new pg.Client({ connectionString: SERVER_URL, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
  } catch (error) {
    throw new Error("Can't reach the test database. Start it with `pnpm db:start`.", {
      cause: error,
    });
  }
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}
