import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, expect, vi } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import type { AuthSettings } from '../accounts/auth.ts';
import { createApp } from '../app.ts';
import { applyMigrations, openDatabase } from '../database/database.ts';
import { schema } from '../graphql/schema.ts';
import { AUTH_SETTINGS } from './auth-settings.ts';
import { useTestDatabase } from './test-database.ts';

export const PASSWORD = 'push the boulder up';
export const ADA = { name: 'Ada', email: 'ada@example.com', password: PASSWORD };

/** Gives a test file the whole server, and deletes every account before each test. */
export function useAccountsApp() {
  const { url } = useTestDatabase();
  const database = openDatabase(url);
  beforeAll(() =>
    applyMigrations(database, fileURLToPath(new URL('../../migrations', import.meta.url))),
  );
  afterAll(() => database.$client.end());
  beforeEach(async () => {
    vi.restoreAllMocks();
    await database.delete(accounts);
  });

  const createServer = (auth: AuthSettings) =>
    createApp({
      database,
      schema,
      queryEditor: false,
      stopping: new AbortController().signal,
      browserOrigins: [auth.publicUrl],
      auth,
    });
  const app = createServer(AUTH_SETTINGS);
  const request = async (path: string, init?: RequestInit, auth?: AuthSettings) =>
    (auth ? createServer(auth) : app).request(path, init);
  /** Sends a body as JSON, or as it is when it's already a text. */
  const post = (path: string, body: unknown, origin = AUTH_SETTINGS.publicUrl, auth?: AuthSettings) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return request(path, { method: 'POST', headers: { origin }, body: text }, auth);
  };
  return { database, request, post };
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
