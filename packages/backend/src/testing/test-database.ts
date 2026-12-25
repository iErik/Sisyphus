import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll } from 'vitest';

// The server that `pnpm db:start` runs. It's fixed, so that tests never touch any other server.
const SERVER_URL = 'postgres://sisyphus:sisyphus@127.0.0.1:5433/sisyphus';

/** Gives a test file an empty database of its own, and deletes it when the file's tests are over. */
export function useTestDatabase(): { url: string } {
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(SERVER_URL);
  url.pathname = name;

  beforeAll(() => runOnServer(`create database ${name}`));
  afterAll(() => runOnServer(`drop database if exists ${name} with (force)`));

  return { url: url.href };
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
