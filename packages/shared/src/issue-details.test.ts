import { expect, test } from 'vitest';
import { cancellationReason, issueChanges, issueDetails } from './issue-details.ts';

const ISSUE = { title: 'Push the boulder', description: '' };

test('trims the title, but never changes the description', () => {
  const description = '    code\r\n\n- [ ] Up  \n';
  expect(issueDetails.parse({ title: ' Push\n', description })).toEqual({ title: 'Push', description });
});

test('trims a cancellation reason and keeps line breaks inside it', () => {
  expect(cancellationReason.parse('  Duplicate of SIS-12\nSee notes  ')).toBe('Duplicate of SIS-12\nSee notes');
  expect(issueChanges.parse({ cancellationReason: null })).toEqual({ cancellationReason: null });
  expect(issueChanges.parse({ cancellationReason: ' \n ' })).toEqual({ cancellationReason: '' });
});

test.each([
  ['title', 'a', ' '],
  ['title', '🪨'.repeat(200), '🪨'.repeat(201)],
  ['title', 'Push it', 'Push\nit'],
  ['description', '🪨'.repeat(100_000), 'a'.repeat(100_001)],
  ['description', '\tcode', 'code\0'],
  ['cancellationReason', '🪨'.repeat(500), '🪨'.repeat(501)],
  ['cancellationReason', 'Line 1\r\n\tLine 2', 'Line 1\0'],
])('accepts one %s and refuses another', (field, accepted, refused) => {
  expect(issueChanges.safeParse({ ...ISSUE, [field]: accepted }).success).toBe(true);
  const { error } = issueChanges.safeParse({ ...ISSUE, [field]: refused });
  expect(error?.issues.map(({ path }) => path)).toEqual([[field]]);
});
