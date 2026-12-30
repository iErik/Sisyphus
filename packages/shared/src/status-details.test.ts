import { expect, test } from 'vitest';
import { isSameStatusName, statusDetails } from './status-details.ts';

test.each([
  ['a', ' \t '],
  ['🪨'.repeat(40), '🪨'.repeat(41)],
  ['In review', 'In\nreview'],
])('accepts the name %j and refuses %j', (accepted, refused) => {
  expect(statusDetails.parse({ name: ` ${accepted} ` })).toEqual({ name: accepted });
  expect(statusDetails.safeParse({ name: refused }).success).toBe(false);
});

test.each([
  ['In Review', 'in review', true],
  ['Révision', 'RE\u0301VISION', true],
  ['In review', 'In reviews', false],
])('compares %j with %j', (one, other, isSame) => {
  expect(isSameStatusName(one, other)).toBe(isSame);
});
