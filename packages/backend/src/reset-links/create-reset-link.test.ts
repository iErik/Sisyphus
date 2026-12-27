import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeEach, expect, test } from 'vitest';
import { hashLinkToken } from '../accounts/link-tokens.ts';
import { openDatabase } from '../database/database.ts';
import { ADA, useAccountsApp } from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { resetLinks } from './reset-links-tables.ts';

const { url, database, post } = useAccountsApp();
const { url: emptyUrl } = useTestDatabase();
const FILE = fileURLToPath(new URL('create-reset-link.ts', import.meta.url));

beforeEach(async () => {
  await post('/auth/setup', ADA);
});

/** Runs the command the way the production image does, in a process of its own. */
function run(emails: string[], databaseUrl = url) {
  const env = {
    DATABASE_URL: databaseUrl,
    PUBLIC_URL: AUTH_SETTINGS.publicUrl,
    AUTH_SECRET: AUTH_SETTINGS.authSecret,
  };
  return new Promise<{ code: unknown; stdout: string; stderr: string }>((resolve) => {
    execFile(process.execPath, [FILE, ...emails], { env }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
}

test('prints a link for the only admin, and says that the command created it', async () => {
  const { code, stdout, stderr } = await run([ADA.email]);
  expect({ code, stderr }).toEqual({ code: 0, stderr: '' });
  const [stored] = await database.select().from(resetLinks);
  const [log, , link] = stdout.split('\n');
  expect(log).toBe(`A reset link for account ${stored?.accountId ?? ''} was created by the server command.`);
  expect(link).toMatch(/^https:\/\/sisyphus\.example\.com\/reset#[\w-]{43}$/);
  expect(stored?.tokenHash).toBe(hashLinkToken(link?.split('#')[1] ?? ''));
});

const missingUrl = new URL(url);
missingUrl.pathname = 'missing';

test.each([
  ['an unknown email', ['nobody@example.com'], url, 'There is no account with this email.'],
  ['no email', [], url, 'Give the email of one account, such as ada@example.com'],
  ['two emails', [ADA.email, ADA.email], url, 'Give the email of one account, such as ada@example.com'],
  ['no database', [ADA.email], missingUrl.href, "Can't connect to the database in DATABASE_URL"],
  ['wrong settings', [ADA.email], 'nonsense', /^Invalid configuration: DATABASE_URL must be/],
])('fails and explains why with %s', async (_, emails, databaseUrl, message) => {
  const { code, stdout, stderr } = await run(emails, databaseUrl);
  expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
  expect(stderr.trim()).toEqual(typeof message === 'string' ? message : expect.stringMatching(message));
  expect(await database.$count(resetLinks)).toBe(0);
});

const NOT_READY =
  "The database isn't ready for this version of Sisyphus. Start the server once, then try again.\n";

test('asks to start the server when the database has no tables, and creates none', async () => {
  const { code, stdout, stderr } = await run([ADA.email], emptyUrl);
  expect({ code, stdout, stderr }).toEqual({ code: 1, stdout: '', stderr: NOT_READY });
  const empty = openDatabase(emptyUrl);
  const { rows } = await empty.$client.query(
    "select schemaname, tablename from pg_tables where schemaname not in ('pg_catalog', 'information_schema')",
  );
  await empty.$client.end();
  expect(rows).toEqual([]);
});

test('asks to start the server when a column is missing', async () => {
  await database.$client.query('alter table reset_link rename revoked_at to old');
  const { code, stderr } = await run([ADA.email]);
  await database.$client.query('alter table reset_link rename old to revoked_at');
  expect({ code, stderr }).toEqual({ code: 1, stderr: NOT_READY });
});

test('says why saving failed, without the values', async () => {
  await database.$client.query('alter table reset_link add constraint broken check (false)');
  const { code, stdout, stderr } = await run([ADA.email]);
  await database.$client.query('alter table reset_link drop constraint broken');
  expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
  expect(stderr).toMatch(/^A query failed: .* violates check constraint "broken"\n$/);
});
