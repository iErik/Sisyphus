import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect, Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { startServer } from './server.ts';
import { AUTH_SETTINGS } from './testing/auth-settings.ts';
import { startRawServer } from './testing/mail-server.ts';
import { writeMigrations } from './testing/sample-migrations.ts';
import { useTestDatabase } from './testing/test-database.ts';

// One each, because a database remembers which migrations it has.
const growing = useTestDatabase();
const failing = useTestDatabase();
const newer = useTestDatabase();
const waiting = useTestDatabase();
const stopping = useTestDatabase();
const limited = useTestDatabase();
const ENVIRONMENT = { PORT: '0', PUBLIC_URL: AUTH_SETTINGS.publicUrl, AUTH_SECRET: AUTH_SETTINGS.authSecret };
let migrations: string;

beforeEach(async () => {
  migrations = await mkdtemp(join(tmpdir(), 'sisyphus-migrations-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(migrations, { recursive: true });
});

/** Writes one sample migration for each statement. */
function writeStatements(statements: string[]): Promise<void> {
  return writeMigrations(
    migrations,
    statements.map((sql, idx) => ({ tag: `sample_${idx.toString()}`, when: idx + 1, sql })),
  );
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

/** Runs it until the test ends. If it never accepts requests, this fails with what it said. */
async function startEntryPoint(environment: NodeJS.ProcessEnv) {
  const server = spawnEntryPoint(environment);
  onTestFinished(() => void server.kill('SIGKILL'));
  let [output, errors] = ['', ''];
  server.stdout.setEncoding('utf8').on('data', (data: string) => { output += data; });
  server.stderr.setEncoding('utf8').on('data', (data: string) => { errors += data; });
  const port = await new Promise<number>((resolve, reject) => {
    const fail = (problem: string) => {
      reject(new Error(`The server ${problem}. It said: ${output}${errors}`));
    };
    // Less than these tests get, so that they fail with this instead.
    const timer = setTimeout(fail, 10_000, "didn't start within 10 seconds");
    server.once('close', () => {
      clearTimeout(timer);
      fail('stopped before it accepted requests');
    });
    server.stdout.on('data', () => {
      const line = /^Sisyphus is listening on port (\d+)\n/m.exec(output);
      if (!line) return;
      clearTimeout(timer);
      resolve(Number(line[1]));
    });
  });
  return { server, port, errors: () => errors };
}

async function runEntryPoint(environment: NodeJS.ProcessEnv) {
  const server = spawnEntryPoint(environment);
  const [errors] = await Promise.all([text(server.stderr), once(server, 'exit')]);
  return { errors, exitCode: server.exitCode };
}

test('applies new migrations at each start, and nothing twice', async () => {
  const start = async () => {
    const server = await startServer({ databaseUrl: growing.url, port: 0, ...AUTH_SETTINGS, isDevelopment: false }, { migrationsFolder: migrations });
    const response = await fetch(`http://127.0.0.1:${server.port.toString()}/health`);
    expect(response.status).toBe(200);
    await server.close();
  };
  const first = 'create table boulder (id int); insert into boulder values (1);';
  const second = 'insert into boulder values (2);';

  await writeStatements([first]);
  await start();
  await start();
  expect(await query(growing.url, 'select id from boulder')).toEqual([{ id: 1 }]);

  await writeStatements([first, second]);
  await start();
  expect(await query(growing.url, 'select id from boulder order by id')).toEqual([{ id: 1 }, { id: 2 }]);
});

test('starts on a database from a newer version only in development', async () => {
  const start = async (isDevelopment: boolean) => {
    const config = { databaseUrl: newer.url, port: 0, ...AUTH_SETTINGS, isDevelopment };
    const server = await startServer(config, { migrationsFolder: migrations });
    await server.close();
  };
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await writeStatements(['select 1;', 'select 2;']);
  await start(false);
  await writeStatements(['select 1;']);

  await expect(start(false)).rejects.toMatchObject({
    message: "Can't apply the database migrations",
    cause: { message: expect.stringContaining('A newer version of Sisyphus') as string },
  });
  expect(warn).not.toHaveBeenCalled();
  await start(true);
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
});

test('stops at once while it waits for another server', async () => {
  const captured = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await writeStatements(['select pg_advisory_xact_lock(1);']);
  const gate = new pg.Client({ connectionString: waiting.url });
  await gate.connect();
  await gate.query('select pg_advisory_lock(1)');
  const waitingFor = async (count: number) => {
    await vi.waitFor(async () => {
      const { rowCount } = await gate.query(
        `select from pg_locks where locktype = 'advisory' and not granted
         and database = (select oid from pg_database where datname = current_database())`,
      );
      expect(rowCount).toBe(count);
    }, 10_000);
  };
  const config = { databaseUrl: waiting.url, port: 0, ...AUTH_SETTINGS, isDevelopment: false };
  const holder = startServer(config, { migrationsFolder: migrations });
  onTestFinished(async () => {
    // Lets the holder finish, also after a failure.
    await gate.end();
    await (await holder).close();
  });
  await waitingFor(1);

  const server = spawnEntryPoint({ DATABASE_URL: waiting.url, ...ENVIRONMENT });
  onTestFinished(() => void server.kill('SIGKILL'));
  const said = Promise.all([text(server.stdout), text(server.stderr)]);
  await waitingFor(2);
  const exited = once(server, 'close', { signal: AbortSignal.timeout(8000) });
  server.kill('SIGTERM');
  await exited;
  expect(server.signalCode).toBe('SIGTERM');
  expect(await said).toEqual(['Another Sisyphus server is preparing this database. Waiting for it to finish.\n', '']);
  expect(captured).not.toHaveBeenCalled();
}, 30_000);

test("doesn't start when a migration fails", async () => {
  // Every way to open a port goes through this, also an HTTP server's.
  const listen = vi.spyOn(Server.prototype, 'listen');
  await writeStatements(['create table half_done (id int);', 'not sql;']);

  await expect(
    startServer({ databaseUrl: failing.url, port: 0, ...AUTH_SETTINGS, isDevelopment: false }, { migrationsFolder: migrations }),
  ).rejects.toThrow(
    "Can't apply the database migrations",
  );
  expect(listen).not.toHaveBeenCalled();
  expect(await query(failing.url, "select to_regclass('half_done') as name")).toEqual([{ name: null }]);
});

test('exits with an error when the configuration is invalid', async () => {
  const { errors, exitCode } = await runEntryPoint({ PORT: 'http' });
  expect(exitCode).toBe(1);
  expect(errors).toBe(
    'Invalid configuration: DATABASE_URL is missing; PORT must be a port number; PUBLIC_URL is missing; AUTH_SECRET is missing\n',
  );
});

test('exits with an error without the web UI, before it needs the database', async () => {
  const { errors, exitCode } = await runEntryPoint({
    DATABASE_URL: 'postgres://nobody@127.0.0.1:1/nothing',
    WEB_UI_FOLDER: migrations,
    ...ENVIRONMENT,
  });
  expect(exitCode).toBe(1);
  expect(errors).toBe(`WEB_UI_FOLDER has no built web UI: there is no index.html in ${migrations}\n`);
});

test("exits with an error that hides the password when it can't reach the database", async () => {
  const { errors, exitCode } = await runEntryPoint({
    DATABASE_URL: 'postgres://sisyphus:secret@127.0.0.1:1/sisyphus',
    ...ENVIRONMENT,
  });
  expect(exitCode).toBe(1);
  expect(errors).toContain("Can't connect to the database in DATABASE_URL");
  expect(errors).not.toContain('secret');
});

test('stops cleanly on two signals, even with a request that never finishes', async () => {
  const { server, port, errors } = await startEntryPoint({ DATABASE_URL: stopping.url, ...ENVIRONMENT });

  const client = connect(port, '127.0.0.1');
  client.on('error', () => undefined);
  onTestFinished(() => void client.destroy());
  client.write('GET /health HTTP/1.1\r\n');
  // An answer on a second connection shows that the server has seen the first one.
  await fetch(`http://127.0.0.1:${port.toString()}/health`);

  const exited = once(server, 'close', { signal: AbortSignal.timeout(8000) });
  server.kill('SIGINT');
  server.kill('SIGTERM');
  await exited;
  expect(errors()).toBe('');
  expect(server.exitCode).toBe(0);
}, 15_000);

const MAIL = { SMTP_HOST: 'localhost', SMTP_FROM: 'sisyphus@example.com', SMTP_ENCRYPTION: 'off' };

test('starts without a working mail server, and warns about it', async () => {
  const environment = { DATABASE_URL: stopping.url, ...ENVIRONMENT };
  const { port, errors } = await startEntryPoint({ ...environment, ...MAIL, SMTP_PORT: '1' });
  await vi.waitFor(() => {
    expect(errors()).toMatch(/^Can't send email: ECONNREFUSED.*\n$/);
  }, 5000);
  expect((await fetch(`http://127.0.0.1:${port.toString()}/health`)).status).toBe(200);
}, 15_000);

test("stops at once while the mail server hasn't answered yet", async () => {
  const mailServer = await startRawServer(() => undefined);
  onTestFinished(mailServer.close);
  const environment = { DATABASE_URL: stopping.url, ...ENVIRONMENT };
  const { server, errors } = await startEntryPoint({ ...environment, ...MAIL, SMTP_PORT: mailServer.port.toString() });
  await vi.waitFor(() => {
    expect(mailServer.sockets).toHaveLength(1);
  });
  const exited = once(server, 'close', { signal: AbortSignal.timeout(1500) });
  server.kill('SIGTERM');
  await exited;
  expect([server.exitCode, errors()]).toEqual([0, '']);
}, 15_000);

// The library skips some of its own checks in tests, so this runs the server as in production.
test.each([
  ["the connection's address, whatever the headers say", '', '203.0.113.', 429],
  ['the address that a trusted proxy gives', '127.0.0.1, ::1', '203.0.113.', 200],
  ['one shared count when a trusted proxy sends nonsense', '127.0.0.1, ::1', 'nonsense-', 429],
])('limits sign-ins by %s', async (_, TRUSTED_PROXIES, address, last) => {
  const { port } = await startEntryPoint({
    DATABASE_URL: limited.url,
    NODE_ENV: 'production',
    TRUSTED_PROXIES,
    ...ENVIRONMENT,
  });
  const post = async (path: string, from: string) => {
    const response = await fetch(`http://127.0.0.1:${port.toString()}/auth/${path}`, {
      method: 'POST',
      headers: {
        'x-forwarded-for': from,
        'x-real-ip': from,
        'x-sisyphus-addresses': from,
        forwarded: `for=${from}`,
      },
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', password: 'push the boulder up' }),
    });
    return response.status;
  };
  await post('setup', `${address}1`);
  const statuses = [];
  for (let time = 1; time <= 6; time++) statuses.push(await post('sign-in', address + time.toString()));
  expect(statuses).toEqual([200, 200, 200, 200, 200, last]);
}, 15_000);
