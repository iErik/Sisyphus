import { expect, test } from 'vitest';
import { isIssuePrefix } from './issue-prefix.ts';

test.each(['SIS', 'sis', 'AB', 'V2', 'ABC123'])('accepts %j', (text) => {
  expect(isIssuePrefix(text)).toBe(true);
});

test.each(['', 'A', 'ABCDEFG', '2V', 'SIS-1', 'MY APP', 'ÁB', 'SIS\n'])('rejects %j', (text) => {
  expect(isIssuePrefix(text)).toBe(false);
});
