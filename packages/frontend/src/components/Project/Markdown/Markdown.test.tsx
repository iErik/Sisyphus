import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { loadFormattedMarkdown, Markdown } from './Markdown.tsx';

beforeAll(loadFormattedMarkdown);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Shows a text, and gives the element around it once its code is there. */
async function show(text: string) {
  const { container } = render(<Markdown text={text} placeholder="Loading" />);
  await vi.waitFor(() => {
    expect(container.textContent).not.toBe('Loading');
  });
  return container;
}

test('shows every format', async () => {
  const text = [
    '# One', '## Two', '### Three', '#### Four', '##### Five',
    '**bold** *italic* ~~crossed out~~ `code`',
    '- a\n  - b', '3. c', '> quote', '```js\nconst a = 1;\n```',
    '| a | b | e |\n| - | -: | :-: |\n| c | d | f |',
  ].join('\n\n');
  const container = await show(text);
  expect(screen.getAllByRole('heading').map(({ tagName }) => tagName)).toEqual(['H3', 'H4', 'H5', 'H6', 'H6']);
  for (const [selector, content] of [
    ['strong', 'bold'],
    ['em', 'italic'],
    ['del', 'crossed out'],
    ['p code', 'code'],
    ['ul ul li', 'b'],
    ['ol[start="3"] li', 'c'],
    ['blockquote', 'quote'],
    ['pre code', 'const a = 1;'],
    ['thead th', 'a'],
  ] as const) {
    expect(container.querySelector(selector)?.textContent.trim()).toBe(content);
  }
  const cells = screen.getAllByRole('cell').map(({ className }) => /text-(left|right|center)/.exec(className)?.[1]);
  expect(cells).toEqual(['left', 'right', 'center']);
  // They scroll sideways, also with the keyboard.
  expect(screen.getByRole('group', { name: 'Code' }).tabIndex).toBe(0);
  expect(screen.getByRole('group', { name: 'Table' }).tabIndex).toBe(0);
});

test('starts its headings right below the title, whatever level they have', async () => {
  await show('## One\n\n### Two\n\n> #### Three\n\n## Four');
  expect(screen.getAllByRole('heading').map(({ tagName }) => tagName)).toEqual(['H3', 'H4', 'H5', 'H3']);
});

test('shows what is done in a checklist, and counts it next to a heading directly above', async () => {
  await show('## Steps\n\n- [x] a\n- [ ] b\n  - [X] c\n- d\n\n## Later\n\nText\n\n- [ ] e\n\n## Plain\n\n- f');
  expect(screen.getAllByRole('heading').map(({ textContent }) => textContent)).toEqual(['Steps 2 of 3', 'Later', 'Plain']);
  const states = screen.getAllByRole('listitem').map((item) => item.querySelector(':scope > [role="img"]')?.ariaLabel);
  expect(states).toEqual(['Done', 'Not done', 'Done', undefined, 'Not done', undefined]);
  expect(screen.queryByRole('checkbox')).toBeNull();
});

test('opens websites in a new tab, and email addresses in the mail app', async () => {
  await show('[a](https://example.com/a) www.example.com [b](mailto:ada@example.com)');
  const links = screen.getAllByRole<HTMLAnchorElement>('link');
  expect(links.map(({ href, target, rel }) => [href, target, rel])).toEqual([
    ['https://example.com/a', '_blank', 'noreferrer'],
    ['http://www.example.com/', '_blank', 'noreferrer'],
    ['mailto:ada@example.com', '', ''],
  ]);
});

test.each([
  'javascript:alert(1)',
  'JaVaScRiPt:alert(1)',
  '&#x6A;avascript:alert(1)',
  '<java\tscript:alert(1)>',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:alert(1)',
  'file:///etc/passwd',
  'blob:https://example.com/a',
  '/auth/sign-out',
  '//example.com',
  '#top',
])('makes no link of %s, also not for an image', async (address) => {
  const container = await show(`[text](${address}) ![image](${address})`);
  expect(container.textContent).toContain('text');
  expect(container.textContent).toContain('image');
  expect(container.querySelector('a, img')).toBeNull();
});

test('shows HTML as text', async () => {
  const html = '<img src="https://example.com/a.png" onerror="alert(1)"> <b>bold</b>';
  const container = await show(`${html}\n\n<script>alert(1)</script>\n\n<iframe src="https://example.com"></iframe>`);
  for (const text of [html, '<script>alert(1)</script>', '<iframe src="https://example.com"></iframe>']) {
    expect(container.textContent).toContain(text);
  }
  expect(container.querySelector('img, b, script, iframe')).toBeNull();
});

test('links to images instead of loading them, and never puts a link in another', async () => {
  const image = 'https://example.com/a.png';
  const container = await show(`![A hill](${image}) ![](${image}) [![Badge](${image})](https://example.com/b)`);
  const links = screen.getAllByRole<HTMLAnchorElement>('link');
  expect(links.map(({ textContent, href }) => [textContent, href])).toEqual([
    ['A hill', image],
    [image, image],
    ['Badge', 'https://example.com/b'],
  ]);
  expect(container.querySelector('img, a a')).toBeNull();
});

test('shows footnotes without links to nowhere', async () => {
  await show('### Big\n\nUp[^1]\n\n[^1]: Slowly');
  within(screen.getByRole('list')).getByText('Slowly');
  // Only for screen readers.
  const heading = screen.getByRole('heading', { level: 3, name: 'Footnotes' });
  expect([heading.id, heading.className]).toEqual(['footnote-label', 'sr-only']);
  // It doesn't count for the levels of the others.
  screen.getByRole('heading', { level: 3, name: 'Big' });
  expect(screen.queryByRole('link')).toBeNull();
});

test('shows a text as it was written if it’s nested too deeply, and then the next one', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const deep = `${'>'.repeat(5000)} deep`;
  const { container, rerender } = render(<Markdown text={deep} placeholder="Loading" />);
  await vi.waitFor(() => {
    expect(container.textContent).toBe(deep);
  }, 20_000);
  rerender(<Markdown text="**bold**" placeholder="Loading" />);
  expect((await screen.findByText('bold')).tagName).toBe('STRONG');
}, 30_000);
