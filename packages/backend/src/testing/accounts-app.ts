import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, expect, vi } from 'vitest';
import { accounts, addressAttempts, failedSignIns } from '../accounts/accounts-tables.ts';
import type { AuthSettings } from '../accounts/auth.ts';
import { createApp } from '../app.ts';
import { applyMigrations, openDatabase } from '../database/database.ts';
import type { Mailer } from '../email/mailer.ts';
import { schema as publicSchema } from '../graphql/schema.ts';
import { invites } from '../invites/invites-tables.ts';
import { DESKTOP_ORIGINS } from '../origins/origins.ts';
import { projects } from '../projects/projects-tables.ts';
import { AUTH_SETTINGS } from './auth-settings.ts';
import { useTestDatabase } from './test-database.ts';

/** How a browser and the desktop app stay signed in. */
export type SignInWay = 'cookie' | 'header';
export const SIGN_IN_WAYS: SignInWay[] = ['cookie', 'header'];

export const PASSWORD = 'push the boulder up';
export const ADA = { name: 'Ada', email: 'ada@example.com', password: PASSWORD };

/** Gives a test file the whole server, and deletes every account, invite, project and count before each test. */
export function useAccountsApp(schema = publicSchema, mailer?: Mailer) {
  const { url } = useTestDatabase();
  const database = openDatabase(url);
  beforeAll(() =>
    applyMigrations(database, fileURLToPath(new URL('../../migrations', import.meta.url))),
  );
  afterAll(() => database.$client.end());
  beforeEach(async () => {
    vi.restoreAllMocks();
    await database.delete(accounts);
    await database.delete(invites);
    await database.delete(projects);
    await database.delete(addressAttempts);
    await database.delete(failedSignIns);
  });

  const createServer = (auth: AuthSettings) =>
    createApp({
      database,
      schema,
      queryEditor: false,
      stopping: new AbortController().signal,
      browserOrigins: [auth.publicUrl],
      mailer,
      auth,
    });
  const app = createServer(AUTH_SETTINGS);
  /** `from` is the address that the connection comes from. */
  const request = async (path: string, init?: RequestInit, auth?: AuthSettings, from?: string) =>
    (auth ? createServer(auth) : app).request(path, init, {
      incoming: { socket: { remoteAddress: from ?? '192.0.2.1' } },
    });
  /** Sends a body as JSON, or as it is when it's already a text. */
  const post = (
    path: string,
    body: unknown,
    origin = AUTH_SETTINGS.publicUrl,
    auth?: AuthSettings,
    from?: string,
  ) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return request(path, { method: 'POST', headers: { origin }, body: text }, auth, from);
  };
  /** Sends a GraphQL query. */
  const ask = (query: string, headers: Record<string, string> = {}, variables = {}) =>
    request('/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ query, variables }),
    });
  /** Signs in, and gives the headers that a browser or the desktop app then sends. */
  const signIn = async (way: SignInWay): Promise<Record<string, string>> => {
    if (way === 'cookie') return browserHeaders(await post('/auth/sign-in', ADA));
    const [origin = ''] = DESKTOP_ORIGINS;
    const { token } = (await (await post('/auth/sign-in', ADA, origin)).json()) as { token: string };
    return { origin, authorization: `Bearer ${token}` };
  };
  const isAnyoneWaiting = async () => {
    const { rowCount } = await database.$client.query(
      "select from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
    );
    return (rowCount ?? 0) >= 1;
  };
  /**
   * Saves other changes, given as SQL, at the moment when `work` waits for what they lock. On a busy
   * machine it can take a while to get there, because some requests hash passwords first. The limit is
   * below the one of the test, so that this says what went wrong.
   */
  const changeWhileWaiting = async <T>(
    changes: string,
    work: () => Promise<T>,
    lastChanges = '',
    limit = 3500,
  ): Promise<T> => {
    const other = await database.$client.connect();
    let working: Promise<T> | undefined;
    try {
      await other.query(`begin; ${changes}`);
      working = work();
      let isFinished = false as boolean;
      const finish = () => {
        isFinished = true;
      };
      working.then(finish, finish);
      const start = performance.now();
      while (!(await isAnyoneWaiting())) {
        if (isFinished) {
          // Gives its own error, if it failed.
          await working;
          throw new Error('The request finished without waiting for a lock.');
        }
        if (performance.now() - start > limit) {
          throw new Error(`The request didn't wait for a lock within ${limit.toString()} ms.`);
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await other.query(`${lastChanges}; commit`);
      return await working;
    } finally {
      // Undoes everything if this failed halfway, and waits for that, so that nothing stays locked. The
      // request can then go on, and has to finish before the next test starts.
      await other.query('rollback').catch(() => undefined);
      other.release(true);
      await Promise.allSettled([working]);
    }
  };
  return { url, database, request, post, ask, signIn, changeWhileWaiting };
}

/** The headers that a browser sends after an answer that signed it in. */
export function browserHeaders(answer: Response): Record<string, string> {
  const cookie = answer.headers.getSetCookie()[0]?.split(';')[0] ?? '';
  return { origin: AUTH_SETTINGS.publicUrl, cookie };
}

/** The status and the code of a plain HTTP answer that refuses something. */
export async function refusalOf(response: Response): Promise<[number, string]> {
  const { error } = (await response.json()) as { error: { code: string } };
  return [response.status, error.code];
}

/** Counts the passwords that get hashed from now on. */
export function countHashes(): () => number {
  const spy = vi.spyOn(crypto, 'scrypt');
  // Makes the library, which imported it by name, use the spy too.
  syncBuiltinESMExports();
  return () => spy.mock.calls.length;
}

/** Keeps the log out of the test's output, and gives everything written to it. */
export function captureLog(): () => string {
  const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
  const spies = methods.map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
  return () => spies.flatMap(({ mock }) => mock.calls.flat().map(String)).join('\n');
}

export function expectNoSecrets(text: string): void {
  expect(text).not.toContain(PASSWORD);
  expect(text).not.toContain(ADA.email);
  expect(text).not.toContain(AUTH_SETTINGS.authSecret);
  // The shapes of a token and of a hash.
  expect(text).not.toMatch(/\b\w{32}\b/);
  expect(text).not.toMatch(/[0-9a-f]{64}/);
}
