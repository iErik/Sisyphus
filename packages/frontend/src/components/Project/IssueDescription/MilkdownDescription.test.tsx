import type { Editor } from '@milkdown/kit/core';
import { editorViewCtx } from '@milkdown/kit/core';
import { afterEach, expect, test } from 'vitest';
import { createDescriptionEditor } from './MilkdownDescription.tsx';

const editors: Editor[] = [];
const roots: HTMLElement[] = [];

afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
  for (const root of roots.splice(0)) root.remove();
});

async function open(text: string) {
  const root = document.createElement('div');
  document.body.append(root);
  roots.push(root);
  const changes: string[] = [];
  const editor = createDescriptionEditor(root, text, {
    onChange: (markdown) => changes.push(markdown),
    isDisabled: () => false,
  });
  editors.push(editor);
  await editor.create();
  return { root, editor, changes };
}

function typeText(editor: Editor, text: string) {
  const view = editor.ctx.get(editorViewCtx);
  for (const character of text) {
    const { from, to } = view.state.selection;
    const handled = view.someProp('handleTextInput', (handle) =>
      handle(view, from, to, character, () => view.state.tr.insertText(character, from, to)),
    );
    if (!handled) view.dispatch(view.state.tr.insertText(character, from, to));
  }
}

test.each([
  ['- ', 'ul li'],
  ['# ', 'h1'],
  ['## ', 'h2'],
  ['> ', 'blockquote'],
  ['- [ ] ', 'li[data-item-type="task"]'],
  ['``` ', 'pre code'],
  ['**bold**', 'strong'],
  ['*italic*', 'em'],
  ['`code`', 'code'],
])('typing Markdown %j works', async (typed, selector) => {
  const { root, editor, changes } = await open('');
  typeText(editor, typed);
  expect(root.querySelector(selector)).not.toBeNull();
  expect(changes.at(-1)).toBeTruthy();
});

test('shows external images as links and refuses dangerous links, loading nothing', async () => {
  const { root } = await open(
    'See [bad](javascript:alert(1)), [good](https://example.com/a) and ![A hill](https://example.com/hill.png).',
  );
  expect(root.querySelector('img')).toBeNull();
  const links = [...root.querySelectorAll<HTMLAnchorElement>('a')].map((link) => link.getAttribute('href'));
  expect(links).toEqual(['https://example.com/a', 'https://example.com/hill.png']);
  expect(root.textContent).toContain('bad');
  expect(links).not.toContain('javascript:alert(1)');
});

test('starts with the given Markdown', async () => {
  const { root } = await open('Hello **world** and `code`');
  expect(root.querySelector('strong')?.textContent).toBe('world');
  expect(root.querySelector('code')?.textContent).toBe('code');
  expect(root.querySelector('[contenteditable="true"]')?.getAttribute('aria-label')).toBe('Description');
});
