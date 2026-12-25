import { expect, test } from 'vitest';
import { prefixHint } from './prefix-hint.ts';

test('shows example IDs for a valid prefix', () => {
  expect(prefixHint('SIS')).toBe('Issues are numbered SIS-1, SIS-2 and so on.');
});

test('explains the rule for an invalid prefix', () => {
  expect(prefixHint('2V')).toBe('Use only letters and numbers, starting with a letter.');
});
