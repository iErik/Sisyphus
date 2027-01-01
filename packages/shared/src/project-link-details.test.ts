import { expect, test } from 'vitest';
import { normalizeProjectLinkUrl, projectLinkDetails, projectLinkHost } from './project-link-details.ts';

test.each([
  ['example.com', 'https://example.com'],
  ['  example.com/docs?a=1#top  ', 'https://example.com/docs?a=1#top'],
  ['http://nas:8080', 'http://nas:8080'],
  ['HTTP://nas:8080/ui', 'http://nas:8080/ui'],
  ['wiki.local:8080/page', 'https://wiki.local:8080/page'],
])('normalizes %j to %j', (input, expected) => {
  expect(normalizeProjectLinkUrl(input)).toBe(expected);
  expect(projectLinkDetails.parse({ url: input }).url).toBe(expected);
});

const INVALID = [
  '', ' ', 'wiki', 'our wiki', 'localhost:8080', 'javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd',
  'ftp://example.com', 'mailto:a@b.com', '//example.com', 'https://user:pass@example.com', 'https://@example.com',
  'user:pass@example.com', 'http://', 'example.', '.example.com', 'https://example.com\nfoo',
  `https://example.com/${'a'.repeat(1981)}`, `example.com/${'a'.repeat(1981)}`,
];
test.each(INVALID)('refuses %j', (input) => {
  expect(normalizeProjectLinkUrl(input)).toBeNull();
  expect(projectLinkDetails.safeParse({ url: input }).success).toBe(false);
});

test('extracts the website host', () => {
  expect([projectLinkHost('https://github.com/a/b'), projectLinkHost('http://nas:8080/ui')]).toEqual([
    'github.com',
    'nas:8080',
  ]);
});
