import { expect, test } from 'vitest';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';
import { schema } from '../graphql/schema.ts';
import { accounts } from './accounts-tables.ts';
import { listAccounts } from './list-accounts.ts';

const { database, post, ask } = useAccountsApp();

test('any account can list everyone, by name', async () => {
  const headers = browserHeaders(await post('/auth/setup', ADA));
  const now = new Date();
  const rest = { emailVerified: false, createdAt: now, updatedAt: now };
  await database.insert(accounts).values([
    { id: '3', name: 'Zoe', email: 'a@example.com', ...rest },
    { id: '2', name: 'Ada', email: 'b@example.com', ...rest },
  ]);
  const list = async () =>
    (await (await ask('{ accounts { name email role } }', headers)).json()) as unknown;
  const everyone = [
    { name: 'Ada', email: 'ada@example.com', role: 'ADMIN' },
    { name: 'Ada', email: 'b@example.com', role: 'MEMBER' },
    { name: 'Zoe', email: 'a@example.com', role: 'MEMBER' },
  ];
  expect(await list()).toEqual({ data: { accounts: everyone } });
  await database.update(accounts).set({ role: 'member' });
  expect(await list()).toEqual({ data: { accounts: everyone.map((one) => ({ ...one, role: 'MEMBER' })) } });
});

test('the API shows only the name, email and role of an account', () => {
  const type = schema.getType('Account');
  expect(type && 'getFields' in type ? Object.keys(type.getFields()) : []).toEqual(['email', 'name', 'role']);
});

test('the list itself refuses someone who is signed out', async () => {
  await expect(listAccounts(database, undefined)).rejects.toMatchObject({ code: 'NOT_SIGNED_IN' });
});
