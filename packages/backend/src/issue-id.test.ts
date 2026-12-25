import { expect, test } from 'vitest';
import { formatIssueId } from './issue-id.ts';

test('joins the prefix and the number', () => {
  expect(formatIssueId('SIS', 12)).toBe('SIS-12');
});

test('refuses an invalid prefix', () => {
  expect(() => formatIssueId('MY APP', 1)).toThrow('Invalid issue prefix: "MY APP"');
});
