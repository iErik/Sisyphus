import { expect, test } from 'vitest';
import { ADA, useAccountsApp } from '../testing/accounts-app.ts';
import { schema } from '../graphql/schema.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { accounts } from './accounts-tables.ts';
import { listAccounts } from './list-accounts.ts';
import { requireAccount, requireAdmin } from './permissions.ts';

const { database, request, post } = useAccountsApp();
const admin = { id: '1', name: 'Ada', email: ADA.email, role: 'admin' as const };
const member = { ...admin, role: 'member' as const };

test('any account can list everyone, by name', async () => {
  const cookie = (await post('/auth/setup', ADA)).headers.getSetCookie()[0]?.split(';')[0] ?? '';
  const now = new Date();
  const rest = { emailVerified: false, createdAt: now, updatedAt: now };
  await database.insert(accounts).values([
    { id: '3', name: 'Zoe', email: 'a@example.com', ...rest },
    { id: '2', name: 'Ada', email: 'b@example.com', ...rest },
  ]);
  const list = async () => {
    const response = await request('/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: AUTH_SETTINGS.publicUrl, cookie },
      body: JSON.stringify({ query: '{ accounts { name email role } }' }),
    });
    return (await response.json()) as unknown;
  };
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

test('tells being signed out from not being allowed', () => {
  expect(requireAccount(member)).toBe(member);
  expect(requireAdmin(admin)).toBe(admin);
  expect(() => requireAdmin(member)).toThrow(expect.objectContaining({ code: 'NOT_ALLOWED' }));
  expect(() => requireAdmin(undefined)).toThrow(expect.objectContaining({ code: 'NOT_SIGNED_IN' }));
});
