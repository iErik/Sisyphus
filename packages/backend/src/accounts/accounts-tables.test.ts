import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { applyMigrations, openDatabase } from '../database/database.ts';
import { useTestDatabase } from '../testing/test-database.ts';
import { accounts } from './accounts-tables.ts';

const { url } = useTestDatabase();
const database = openDatabase(url);

beforeAll(() =>
  applyMigrations(database, fileURLToPath(new URL('../../migrations', import.meta.url))),
);
afterAll(() => database.$client.end());

function add(id: string, email: string) {
  const now = new Date();
  const account = { id, email, name: 'Ada', emailVerified: false, createdAt: now, updatedAt: now };
  return database.insert(accounts).values(account).returning({ role: accounts.role });
}

test("doesn't store two emails that differ only in capitals", async () => {
  expect(await add('1', 'ada@example.com')).toHaveLength(1);
  await expect(add('2', 'ada@example.com')).rejects.toMatchObject({
    cause: { constraint: 'account_email_unique' },
  });
  await expect(add('2', 'Ada@example.com')).rejects.toMatchObject({
    cause: { constraint: 'account_email_is_lowercase' },
  });
});

test('makes an account a member unless told otherwise', async () => {
  expect(await add('3', 'grace@example.com')).toEqual([{ role: 'member' }]);
});
