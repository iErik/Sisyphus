import { expect, test } from 'vitest';
import { issueBranchName } from './branch-name.ts';

test('uses the ID and the title in lowercase, with accents removed and other characters as one hyphen', () => {
  expect(issueBranchName('SIS-10', 'Add the GraphQL endpoint')).toBe('sis-10-add-the-graphql-endpoint');
  expect(issueBranchName('SIS-10', '  Café déjà vu — über  ')).toBe('sis-10-cafe-deja-vu-uber');
  expect(issueBranchName('SIS-10', 'Fix: API & UI!!')).toBe('sis-10-fix-api-ui');
});
test('leaves out a title without Latin letters or numbers, and non-decomposing letters become hyphens', () => {
  expect(issueBranchName('SIS-10', '🪨 石 🔥')).toBe('sis-10');
  expect(issueBranchName('SIS-10', '')).toBe('sis-10');
  expect(issueBranchName('SIS-10', 'Straße Øresund')).toBe('sis-10-stra-e-resund');
});
test('cuts a long title at a whole word, with at most 60 characters', () => {
  const branch = issueBranchName('SIS-12', 'One two three four five six seven eight nine ten eleven twelve');
  expect([branch, branch.length <= 60, branch.endsWith('-')]).toEqual(['sis-12-one-two-three-four-five-six-seven-eight-nine-ten', true, false]);
});
test('cuts a first word that does not fit to the limit', () => {
  expect(issueBranchName('SIS-10', 'a'.repeat(80))).toBe(`sis-10-${'a'.repeat(53)}`);
});
