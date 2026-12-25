import { expect, test } from 'vitest';
import { isIssuePrefix } from './issue-prefix.ts';

test.each(['SIS', 'A', 'V2'])('accepts %j', (text) => {
  expect(isIssuePrefix(text)).toBe(true);
});

test.each(['', '2V', 'SIS-1', 'MY APP', 'SIS\n'])('rejects %j', (text) => {
  expect(isIssuePrefix(text)).toBe(false);
});
