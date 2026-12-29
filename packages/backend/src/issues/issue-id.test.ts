import { expect, test } from 'vitest';
import { formatIssueId, parseIssueId } from './issue-id.ts';

test('joins the prefix and the number', () => {
  expect(formatIssueId('SIS', 12)).toBe('SIS-12');
});

test('refuses an invalid prefix', () => {
  expect(() => formatIssueId('MY APP', 1)).toThrow('Invalid issue prefix: "MY APP"');
});

test.each(['SIS-12', 'sis-12'])('takes %j apart', (id) => {
  expect(parseIssueId(id)).toEqual({ prefix: 'SIS', number: 12 });
});

test.each(['', 'SIS', 'SIS-', '-12', 'SIS-0', 'SIS-012', 'SIS-1.5', 'SIS-12\n', 'S-1', 'SIS-9999999999'])(
  'finds nothing in %j',
  (id) => {
    expect(parseIssueId(id)).toBeUndefined();
  },
);
