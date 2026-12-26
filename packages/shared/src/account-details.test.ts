import { expect, test } from 'vitest';
import { ACCOUNT_LIMITS, accountDetails, countCharacters } from './account-details.ts';

const ADA = { name: 'Ada', email: 'ada@example.com', password: 'push the boulder up' };

test('trims the name and makes the email lowercase, but never changes the password', () => {
  const details = { name: ' Ada\n', email: 'Ada@Example.COM', password: '  Push the Boulder ' };
  expect(accountDetails.parse(details)).toEqual({ ...details, name: 'Ada', email: 'ada@example.com' });
});

// An emoji such as 🪨 counts as 1 here, although JavaScript gives it a length of 2.
test.each([
  ['name', 'a', ' \t '],
  ['name', ` ${'a'.repeat(100)} `, 'a'.repeat(101)],
  ['name', '🪨'.repeat(100), '🪨'.repeat(101)],
  ['name', 'Ada Lovelace', 'Ada\nLovelace'],
  ['email', `${'a'.repeat(60)}@${'b'.repeat(60)}.example`, `${'a'.repeat(243)}@example.com`],
  ['email', 'ada@example.com', 'ada@example'],
  ['password', 'a'.repeat(12), 'a'.repeat(11)],
  ['password', 'a'.repeat(128), 'a'.repeat(129)],
  ['password', '🪨'.repeat(12), '🪨'.repeat(11)],
])('accepts the %s %j and refuses %j', (field, accepted, refused) => {
  expect(accountDetails.safeParse({ ...ADA, [field]: accepted }).success).toBe(true);
  const { error } = accountDetails.safeParse({ ...ADA, [field]: refused });
  expect(error?.issues.map(({ path }) => path)).toEqual([[field]]);
});

test.each(['a', '🪨', 'é', '👩‍🚀'])('counts %j the way the rules do', (text) => {
  const { max } = ACCOUNT_LIMITS.password;
  const longest = text.repeat(Math.floor(max / countCharacters(text)));
  const fits = (password: string) => accountDetails.safeParse({ ...ADA, password }).success;
  expect([fits(longest), fits(longest + text)]).toEqual([true, false]);
});
