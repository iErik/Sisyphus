import { expect, test } from 'vitest';
import { issueDetails } from './issue-details.ts';

const ISSUE = { title: 'Push the boulder', description: '' };

test('trims the title, but never changes the description', () => {
  const description = '    code\r\n\n- [ ] Up  \n';
  expect(issueDetails.parse({ title: ' Push\n', description })).toEqual({ title: 'Push', description });
});

test.each([
  ['title', 'a', ' '],
  ['title', '🪨'.repeat(200), '🪨'.repeat(201)],
  ['title', 'Push it', 'Push\nit'],
  ['description', '🪨'.repeat(100_000), 'a'.repeat(100_001)],
  ['description', '\tcode', 'code\0'],
])('accepts one %s and refuses another', (field, accepted, refused) => {
  expect(issueDetails.safeParse({ ...ISSUE, [field]: accepted }).success).toBe(true);
  const { error } = issueDetails.safeParse({ ...ISSUE, [field]: refused });
  expect(error?.issues.map(({ path }) => path)).toEqual([[field]]);
});
