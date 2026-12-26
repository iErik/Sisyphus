import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { startServer } from './server.ts';
import { AUTH_SETTINGS } from './testing/auth-settings.ts';
import { findFreePort } from './testing/find-free-port.ts';
import { useTestDatabase } from './testing/test-database.ts';

// One each, because a database remembers which migrations it has.
const growing = useTestDatabase();
const failing = useTestDatabase();
const stopping = useTestDatabase();
const ENVIRONMENT = { PUBLIC_URL: AUTH_SETTINGS.publicUrl, AUTH_SECRET: AUTH_SETTINGS.authSecret };
let migrations: string;

beforeEach(async () => {
  migrations = await mkdtemp(join(tmpdir(), 'sisyphus-migrations-'));
});

afterEach(async () => {
  await rm(migrations, { recursive: true });
});

/** Writes sample migrations in the layout that Drizzle generates. */
async function writeMigrations(statements: string[]): Promise<void> {
  const entries = statements.map((_, idx) => ({
    idx,
    version: '7',
    when: idx + 1,
    tag: `sample_${idx.toString()}`,
    breakpoints: true,
  }));
  await mkdir(join(migrations, 'meta'), { recursive: true });
  await writeFile(
    join(migrations, 'meta/_journal.json'),
    JSON.stringify({ version: '7', dialect: 'postgresql', entries }),
  );
  for (const [idx, statement] of statements.entries()) {
    await writeFile(join(migrations, `sample_${idx.toString()}.sql`), statement);
  }
}

async function query(url: string, statement: string): Promise<unknown[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<Record<string, unknown>>(statement)).rows;
  } finally {
    await client.end();
  }
}

/** Runs the real entry point, for what only shows from outside the process. */
function spawnEntryPoint(environment: NodeJS.ProcessEnv) {
  const file = fileURLToPath(new URL('index.ts', import.meta.url));
  return spawn(process.execPath, [file], { env: environment });
}

async function runEntryPoint(environment: NodeJS.ProcessEnv) {
  const server = spawnEntryPoint(environment);
  const [errors] = await Promise.all([text(server.stderr), once(server, 'exit')]);
  return { errors, exitCode: server.exitCode };
}

test('applies new migrations at each start, and nothing twice', async () => {
  const port = await findFreePort();
  const start = async () => {
    const server = await startServer({ databaseUrl: growing.url, port, ...AUTH_SETTINGS, isDevelopment: false }, { migrationsFolder: migrations });
    const response = await fetch(`http://127.0.0.1:${port.toString()}/health`);
    expect(response.status).toBe(200);
    await server.close();
  };
  const first = 'create table boulder (id int); insert into boulder values (1);';
  const second = 'insert into boulder values (2);';

  await writeMigrations([first]);
  await start();
  await start();
  expect(await query(growing.url, 'select id from boulder')).toEqual([{ id: 1 }]);

  await writeMigrations([first, second]);
  await start();
  expect(await query(growing.url, 'select id from boulder order by id')).toEqual([{ id: 1 }, { id: 2 }]);
});

test("doesn't start when a migration fails", async () => {
  const port = await findFreePort();
  await writeMigrations(['create table half_done (id int);', 'not sql;']);

  await expect(
    startServer({ databaseUrl: failing.url, port, ...AUTH_SETTINGS, isDevelopment: false }, { migrationsFolder: migrations }),
  ).rejects.toThrow(
    "Can't apply the database migrations",
  );
  await expect(fetch(`http://127.0.0.1:${port.toString()}/health`)).rejects.toThrow();
  expect(await query(failing.url, "select to_regclass('half_done') as name")).toEqual([{ name: null }]);
});

test('exits with an error when the configuration is invalid', async () => {
  const { errors, exitCode } = await runEntryPoint({ PORT: 'http' });
  expect(exitCode).toBe(1);
  expect(errors).toBe(
    'Invalid configuration: DATABASE_URL is missing; PORT must be a port number; PUBLIC_URL is missing; AUTH_SECRET is missing\n',
  );
});

test("exits with an error that hides the password when it can't reach the database", async () => {
  const port = await findFreePort();
  const { errors, exitCode } = await runEntryPoint({
    DATABASE_URL: `postgres://sisyphus:secret@127.0.0.1:${port.toString()}/sisyphus`,
    ...ENVIRONMENT,
  });
  expect(exitCode).toBe(1);
  expect(errors).toContain("Can't connect to the database in DATABASE_URL");
  expect(errors).not.toContain('secret');
});

test('stops cleanly on two signals, even with a request that never finishes', async () => {
  const port = await findFreePort();
  const server = spawnEntryPoint({ DATABASE_URL: stopping.url, PORT: port.toString(), ...ENVIRONMENT });
  const errors = text(server.stderr);
  await once(server.stdout, 'data');

  const client = connect(port, '127.0.0.1');
  client.on('error', () => undefined);
  client.write('GET /health HTTP/1.1\r\n');
  // An answer on a second connection shows that the server has seen the first one.
  await fetch(`http://127.0.0.1:${port.toString()}/health`);

  try {
    const exited = once(server, 'exit', { signal: AbortSignal.timeout(8000) });
    server.kill('SIGINT');
    server.kill('SIGTERM');
    await exited;
    expect(await errors).toBe('');
    expect(server.exitCode).toBe(0);
  } finally {
    client.destroy();
    server.kill('SIGKILL');
  }
}, 15_000);
