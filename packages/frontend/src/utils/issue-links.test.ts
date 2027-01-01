import { expect, test } from 'vitest';
import { splitIssueIds } from './issue-links.ts';

const PREFIXES = new Set(['SIS', 'HOME']);

test('finds IDs of existing projects, also next to punctuation', () => {
  expect(splitIssueIds('After SIS-12, see (HOME-4) and SIS-9.', PREFIXES)).toEqual([
    { kind: 'text', text: 'After ' },
    { kind: 'issue', id: 'SIS-12' },
    { kind: 'text', text: ', see (' },
    { kind: 'issue', id: 'HOME-4' },
    { kind: 'text', text: ') and ' },
    { kind: 'issue', id: 'SIS-9' },
    { kind: 'text', text: '.' },
  ]);
});

test.each([
  'UTF-8',
  'sis-12',
  'Sis-12',
  'XSIS-12',
  '1SIS-12',
  'my-SIS-12',
  'SIS-012',
  'SIS-0',
  'SIS-12a',
  'SIS-12-extra',
  'SIS-1234567890',
  'SIS-12@example.com',
  'https://example.com/projects/SIS/issue/SIS-12',
  'https://example.com/?id=SIS-12',
  'HTTPS://example.com/?id=SIS-12',
  'www.example.com/SIS-12',
  'wWw.example.com/?id=SIS-12',
  'example.com/SIS-12',
  'example.com/?id=SIS-12',
  'example.com?id=SIS-12',
  'docs.example.com#SIS-12',
  'docs.example.com:8080/#SIS-12',
  '(SIS-12.example.com).',
  'SIS-12.example.com:8080',
])('leaves %s as plain text', (text) => {
  expect(splitIssueIds(text, PREFIXES)).toEqual([{ kind: 'text', text }]);
});

test('keeps a web address as plain text and still links an ID after it', () => {
  expect(splitIssueIds('See https://example.com/SIS-1 and SIS-2', PREFIXES)).toEqual([
    { kind: 'text', text: 'See https://example.com/SIS-1 and ' },
    { kind: 'issue', id: 'SIS-2' },
  ]);
});

test('does not mistake dotted issue IDs for a hostname', () => {
  expect(splitIssueIds('SIS-12.HOME-4.', PREFIXES)).toEqual([
    { kind: 'issue', id: 'SIS-12' },
    { kind: 'text', text: '.' },
    { kind: 'issue', id: 'HOME-4' },
    { kind: 'text', text: '.' },
  ]);
});
