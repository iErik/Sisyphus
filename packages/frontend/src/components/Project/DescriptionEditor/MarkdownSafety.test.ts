import { expect, test } from 'vitest';
import { canEditInMilkdown } from './MarkdownSafety.ts';

test.each([
  ['a table', '| a | b |\n| - | -: |\n| c | d |'],
  ['nested lists', '- a\n  - b\n    - c'],
  ['checklists', '- [x] done\n- [ ] open'],
  ['HTML', '<div>hello</div>\n\n<b>bold</b>'],
  ['a comment', '<!-- note -->'],
  ['a footnote', 'Text[^1]\n\n[^1]: Note'],
  ['code inside code', '````md\n```js\nconst a = 1;\n```\n````'],
  ['a tag', 'Use <T> and <https://example.com>.'],
  ['a used reference link', 'See [the docs][ref].\n\n[ref]: https://example.com "Title"'],
  ['an image', '![A hill](https://example.com/a.png)'],
])('opens and saves %s without changing its meaning', async (_name, markdown) => {
  expect(await canEditInMilkdown(markdown)).toBe(true);
});

test.each([
  ['an unused link definition', 'Text\n\n[unused]: https://example.com'],
  ['an empty list item', '- one\n- \n- three'],
  ['a GitHub alert', '> [!NOTE]\n> Watch this'],
  ['a lowercase alert', '> [!note]\n> Watch this'],
  ['an alert with trailing space', '> [!NOTE] \n> Watch this'],
  ['a tip alert', '> [!TIP]\n> Watch this'],
  ['a warning alert', '> [!WARNING]\n> Watch this'],
  ['a duplicate link definition', '[one][a]\n\n[a]: https://one.example\n[a]: https://two.example'],
])('shows %s as plain Markdown', async (_name, markdown) => {
  expect(await canEditInMilkdown(markdown)).toBe(false);
});
