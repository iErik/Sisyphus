import { expect, test } from 'vitest';
import { requireAccount, requireAdmin } from './permissions.ts';

const admin = { id: '1', name: 'Ada', email: 'ada@example.com', role: 'admin' as const };
const member = { ...admin, role: 'member' as const };

test('tells being signed out from not being allowed', () => {
  expect(requireAccount(member)).toBe(member);
  expect(requireAdmin(admin)).toBe(admin);
  expect(() => requireAdmin(member)).toThrow(expect.objectContaining({ code: 'NOT_ALLOWED' }));
  expect(() => requireAdmin(undefined)).toThrow(expect.objectContaining({ code: 'NOT_SIGNED_IN' }));
});
