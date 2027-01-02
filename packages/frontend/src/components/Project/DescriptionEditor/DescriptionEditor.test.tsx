import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { DescriptionEditor, type DescriptionEditorProps } from './DescriptionEditor.tsx';
import { canEditInMilkdown } from './MarkdownSafety.ts';

Object.assign(Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0 }) });
beforeAll(async () => {
  await import('./MilkdownDescription/MilkdownDescription.tsx');
  await canEditInMilkdown('');
}, 30_000);
afterEach(cleanup);

const UNSAFE = 'Text\n\n[unused]: https://example.com';
const busy = (name = 'Save') => screen.getByRole('button', { name }).getAttribute('aria-disabled');
const descriptionOf = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ');

async function show(initialText: string, props: Partial<DescriptionEditorProps> = {}) {
  const callbacks = {
    onSave: vi.fn<DescriptionEditorProps['onSave']>().mockResolvedValue(undefined),
    onClose: vi.fn(), onCancel: vi.fn(), onChange: vi.fn(),
  };
  const view = render(<DescriptionEditor initialText={initialText} {...callbacks} {...props} />);
  const editor = await screen.findByRole('textbox', { name: 'Description' }, { timeout: 5000 });
  return { ...callbacks, editor, view };
}

async function typeInto(element: HTMLElement, text: string) {
  for (const char of text) {
    element.focus();
    const node = document.createTextNode(char);
    (element.querySelector('p') ?? element).append(node);
    const range = document.createRange();
    range.setStart(node, 1); range.collapse(true);
    const selection = document.getSelection();
    selection?.removeAllRanges(); selection?.addRange(range);
    fireEvent.input(element);
    await new Promise((resolve) => setTimeout(resolve, 26));
  }
}

function paste(element: HTMLElement, html = '', text = '') {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  const getData = (type: string) => (type === 'text/html' ? html : type === 'text/plain' ? text : '');
  Object.defineProperty(event, 'clipboardData', { value: { getData } });
  fireEvent(element, event);
}

test('opens Markdown the editor would damage as plain text and saves a change', async () => {
  const { onSave, onChange, editor } = await show(UNSAFE);
  expect(editor.tagName).toBe('TEXTAREA');
  expect(screen.getByText(/shown as plain text/i)).toBeTruthy();
  expect(busy()).toBe('true');
  fireEvent.change(editor, { target: { value: 'Changed' } });
  expect(onChange).toHaveBeenCalledWith('Changed');
  expect(busy()).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => { expect(onSave).toHaveBeenCalledWith('Changed'); });
});

test('saves with Ctrl+Enter and ⌘+Enter, and never without a change', async () => {
  const { onSave, editor } = await show(UNSAFE);
  fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(editor, { target: { value: 'One' } });
  fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
  await waitFor(() => { expect(onSave).toHaveBeenCalledWith('One'); });
  fireEvent.change(editor, { target: { value: 'Two' } });
  fireEvent.keyDown(editor, { key: 'Enter', metaKey: true });
  await waitFor(() => { expect(onSave).toHaveBeenCalledWith('Two'); });
});

test('Escape closes only when nothing changed, ignores IME composition, and Cancel discards', async () => {
  const { onCancel, onClose, editor } = await show(UNSAFE);
  fireEvent.keyDown(editor, { key: 'Escape', isComposing: true });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onCancel).not.toHaveBeenCalled();
  fireEvent.change(editor, { target: { value: 'Changed' } });
  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
});

test('locks the editor while saving, prevents double saves, and keeps the text on failure', async () => {
  let finish!: () => void;
  const onSave = vi.fn<DescriptionEditorProps['onSave']>(() => new Promise<void>((resolve) => {
    finish = resolve;
  }));
  const onCancel = vi.fn();
  const { editor } = await show(UNSAFE, { onSave, onCancel });
  fireEvent.change(editor, { target: { value: 'New text' } });
  fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
  fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(editor).toHaveProperty('readOnly', true);
  expect(busy('Saving…')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).not.toHaveBeenCalled();
  finish();
  await waitFor(() => { expect(editor).toHaveProperty('readOnly', false); });
  onSave.mockRejectedValueOnce(new Error('Someone changed this description in the meantime.'));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Someone changed'));
  expect(editor).toHaveProperty('value', 'New text');
});

test('shows a live validation note and describes the field, and locks when disabled', async () => {
  const { editor, view } = await show(UNSAFE);
  expect(document.querySelector('[aria-live="polite"]')).not.toBeNull();
  fireEvent.change(editor, { target: { value: 'x'.repeat(100_001) } });
  expect(screen.getByText(/up to 100,000 characters/i)).toBeTruthy();
  expect(editor.getAttribute('aria-invalid')).toBe('true');
  expect(descriptionOf(editor)).toContain('Use up to 100,000 characters');
  expect(busy()).toBe('true');
  view.rerender(<DescriptionEditor initialText={UNSAFE} isDisabled onSave={vi.fn()} onClose={vi.fn()} onCancel={vi.fn()} />);
  expect(editor).toHaveProperty('readOnly', true);
});

test('shows safe links, tables without inline styles, and sanitizes pasted HTML', async () => {
  const { editor } = await show(
    'See [bad](javascript:alert(1)), [good](https://example.com/a), ![A hill](https://example.com/hill.png), [![Badge](https://example.com/b.png)](https://example.com/c).\n\n| a | b |\n| :- | -: |\n| c | d |',
  );
  expect(editor.querySelector('img[src]')).toBeNull();
  expect(editor.querySelector('a a')).toBeNull();
  expect([...editor.querySelectorAll<HTMLAnchorElement>('a')].map((link) => link.getAttribute('href'))).toEqual([
    'https://example.com/a', 'https://example.com/hill.png', 'https://example.com/c',
  ]);
  expect(editor.querySelector('[style]')).toBeNull();
  expect(editor.querySelector('th.text-right')).not.toBeNull();
  expect(editor.textContent).toContain('bad');
  paste(editor, '<img src="https://example.com/b.png"><a href="tel:123">call</a>');
  await waitFor(() => { expect(editor.textContent).toContain('call'); });
  expect(editor.querySelector('img[src]')).toBeNull();
  expect(editor.querySelector('a[href^="tel:"]')).toBeNull();
});

test('renders checklist checkboxes, toggles them, and treats toggling back as unchanged', async () => {
  const { onSave, onClose, editor } = await show('- [ ] Todo');
  const checkbox = await screen.findByRole('checkbox', { name: 'Todo' });
  expect(checkbox).toHaveProperty('checked', false);
  fireEvent.click(checkbox);
  await waitFor(() => { expect(checkbox).toHaveProperty('checked', true); });
  fireEvent.click(checkbox);
  await waitFor(() => { expect(busy()).toBe('true'); });
  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => { expect(onSave).toHaveBeenCalledWith(expect.stringContaining('- [x] Todo')); });
  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
});

test('preserves images and table alignment through Markdown paste and editor copy/paste', async () => {
  const markdown = '![A hill](https://example.com/hill.png)\n\n[![Badge](https://example.com/b.png)](https://example.com/c)\n\n![Unsafe](javascript:alert(1))\n\n| left | center | right |\n| :- | :-: | -: |\n| a | b | c |';
  const first = await show('');
  paste(first.editor, '', markdown);
  await waitFor(() => { expect(first.editor.querySelector('th.text-center')).not.toBeNull(); });
  expect(first.editor.querySelector('img[src]')).toBeNull();
  expect(first.editor.querySelector('a a')).toBeNull();
  const clipboard = new Map<string, string>();
  const copy = Object.defineProperty(new Event('copy', { bubbles: true, cancelable: true }), 'clipboardData', {
    value: { clearData: () => { clipboard.clear(); }, setData: (type: string, value: string) => clipboard.set(type, value) },
  });
  fireEvent.keyDown(first.editor, { key: 'a', ctrlKey: true });
  fireEvent(first.editor, copy);
  first.view.unmount();
  const second = await show('');
  paste(second.editor, clipboard.get('text/html'), clipboard.get('text/plain'));
  await waitFor(() => { expect(second.editor.querySelectorAll('th.text-center, th.text-right')).toHaveLength(2); });
  expect(second.editor.querySelector('img[src]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => { expect(second.onSave).toHaveBeenCalledWith(expect.stringContaining('![A hill](https://example.com/hill.png)')); });
  const saved = second.onSave.mock.calls[0]?.[0] ?? '';
  expect(saved).toContain('[![Badge](https://example.com/b.png)](https://example.com/c)');
  expect(saved).toContain('![Unsafe](javascript:alert\\(1\\))');
  expect(saved).toMatch(/\|\s*:-+\s*\|\s*:-+:\s*\|\s*-+:\s*\|/);
});

test.each([['- ', 'ul li'], ['# ', 'h1'], ['> ', 'blockquote'], ['**bold**', 'strong'], ['*italic*', 'em'], ['`code`', 'code']])(
  'typing Markdown %j works through the editor', async (typed, selector) => {
    const { editor } = await show('');
    await typeInto(editor, typed);
    await waitFor(() => { expect(editor.querySelector(selector)).not.toBeNull(); });
  },
);

test('shows the rich editor for safe Markdown, and disables editing when locked', async () => {
  const { editor, view, onSave, onClose } = await show('Hello **world**');
  expect(editor.getAttribute('contenteditable')).toBe('true');
  expect(editor.querySelector('strong')?.textContent).toBe('world');
  expect(busy()).toBe('true');
  fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
  expect(onSave).not.toHaveBeenCalled();
  view.rerender(<DescriptionEditor initialText="Hello **world**" isDisabled onSave={onSave} onClose={onClose} onCancel={vi.fn()} />);
  await waitFor(() => { expect(editor.getAttribute('contenteditable')).toBe('false'); });
  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('marks the rich editor invalid and describes it when validation fails', async () => {
  const { editor } = await show('x'.repeat(100_001));
  expect(editor.getAttribute('aria-invalid')).toBe('true');
  expect(descriptionOf(editor)).toContain('Use up to 100,000 characters');
});

function selectAllIn(editor: HTMLElement) {
  editor.focus();
  fireEvent.keyDown(editor, { key: 'a', ctrlKey: true });
}

test.each([
  ['Bold', 'text', 'strong'],
  ['Italic', 'text', 'em'],
  ['Strikethrough', 'text', 'del, s'],
  ['Code', 'text', 'code'],
] as const)('applies %s from the formatting bar and marks it active', async (name, typed, selector) => {
  const { editor } = await show(typed);
  selectAllIn(editor);
  const button = await screen.findByRole('button', { name });
  fireEvent.click(button);
  await waitFor(() => { expect(editor.querySelector(selector)).not.toBeNull(); });
  expect(button.getAttribute('aria-pressed')).toBe('true');
});

test('toggles bulleted, numbered and task lists from the formatting bar', async () => {
  const { editor } = await show('Item');
  selectAllIn(editor);
  fireEvent.click(await screen.findByRole('button', { name: 'Bulleted list' }));
  await waitFor(() => { expect(editor.querySelector('ul li')).not.toBeNull(); });
  fireEvent.click(screen.getByRole('button', { name: 'Numbered list' }));
  await waitFor(() => { expect(editor.querySelector('ol li')).not.toBeNull(); });
  fireEvent.click(screen.getByRole('button', { name: 'Checklist' }));
  await waitFor(() => { expect(editor.querySelector('input[type="checkbox"]')).not.toBeNull(); });
  expect(screen.getByRole('button', { name: 'Checklist' }).getAttribute('aria-pressed')).toBe('true');
});

test('toggles quotes and code blocks from the formatting bar', async () => {
  const quoted = await show('Quote');
  selectAllIn(quoted.editor);
  fireEvent.click(await screen.findByRole('button', { name: 'Quote' }));
  await waitFor(() => { expect(quoted.editor.querySelector('blockquote')).not.toBeNull(); });
  expect(screen.getByRole('button', { name: 'Quote' }).getAttribute('aria-pressed')).toBe('true');
  quoted.view.unmount();

  const coded = await show('Code');
  selectAllIn(coded.editor);
  fireEvent.click(await screen.findByRole('button', { name: 'Code block' }));
  await waitFor(() => { expect(coded.editor.querySelector('pre')).not.toBeNull(); });
  expect(screen.getByRole('button', { name: 'Code block' }).getAttribute('aria-pressed')).toBe('true');
});

test('chooses a heading from the bar, and smaller headings keep their level when saved', async () => {
  const { editor, onSave, view } = await show('Big');
  selectAllIn(editor);
  const heading = await screen.findByRole('button', { name: 'Heading' });
  fireEvent.pointerDown(heading, { button: 0, pointerType: 'mouse' });
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Heading 2' }));
  await waitFor(() => { expect(editor.querySelector('h2')?.textContent).toBe('Big'); });
  await waitFor(() => { expect(heading.getAttribute('aria-pressed')).toBe('true'); });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => { expect(onSave).toHaveBeenCalledWith(expect.stringContaining('## Big')); });
  view.unmount();

  const smaller = await show('#### Small');
  await waitFor(() => { expect(smaller.editor.querySelector('h4')).not.toBeNull(); });
  selectAllIn(smaller.editor);
  fireEvent.click(await screen.findByRole('button', { name: 'Bold' }));
  await waitFor(() => { expect(smaller.editor.querySelector('h4 strong')?.textContent).toBe('Small'); });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => { expect(smaller.onSave.mock.calls[0]?.[0]).toMatch(/^####\s+\*\*Small\*\*/); });
});

test('adds, changes and removes a link from the bar, and refuses a script address', async () => {
  const { editor } = await show('Example');
  selectAllIn(editor);
  fireEvent.click(await screen.findByRole('button', { name: 'Link' }));
  const field = await screen.findByLabelText('Link address');
  fireEvent.change(field, { target: { value: 'javascript:alert(1)' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
  expect(screen.getByText(/Use an http, https or mailto address/)).toBeTruthy();
  expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(editor.querySelector('a')).toBeNull();

  fireEvent.change(field, { target: { value: 'https://example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add link' }));
  await waitFor(() => {
    expect(editor.querySelector('a[href^="https://example.com"]')?.textContent).toBe('Example');
  });
  await waitFor(() => { expect(screen.getByRole('button', { name: 'Link' }).getAttribute('aria-pressed')).toBe('true'); });

  selectAllIn(editor);
  fireEvent.click(screen.getByRole('button', { name: 'Link' }));
  const change = await screen.findByLabelText('Link address');
  expect(change).toHaveProperty('value', 'https://example.com/');
  fireEvent.change(change, { target: { value: 'https://other.test/a' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update link' }));
  await waitFor(() => {
    expect(editor.querySelector('a[href="https://other.test/a"]')).not.toBeNull();
  });

  selectAllIn(editor);
  fireEvent.click(screen.getByRole('button', { name: 'Link' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Remove link' }));
  await waitFor(() => { expect(editor.querySelector('a')).toBeNull(); });
});

test('the formatting bar has a toolbar with named toggle buttons', async () => {
  await show('text');
  const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });
  expect(within(toolbar).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
    'Heading', 'Bold', 'Italic', 'Strikethrough', 'Code', 'Link',
    'Bulleted list', 'Numbered list', 'Checklist', 'Quote', 'Code block',
  ]);
});

test('shows headings as a radio group with paragraph or the current small heading checked', async () => {
  const plain = await show('Plain');
  const heading = await screen.findByRole('button', { name: 'Heading' });
  fireEvent.pointerDown(heading, { button: 0, pointerType: 'mouse' });
  expect((await screen.findByRole('menuitemradio', { name: 'Paragraph' })).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByRole('menuitemradio', { name: 'Heading 1' }).getAttribute('aria-checked')).toBe('false');
  plain.view.unmount();

  for (const level of [4, 5, 6]) {
    const number = String(level);
    const smaller = await show(`${'#'.repeat(level)} Small`);
    await waitFor(() => { expect(smaller.editor.querySelector(`h${number}`)).not.toBeNull(); });
    const trigger = await screen.findByRole('button', { name: 'Heading' });
    expect(trigger.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' });
    const current = await screen.findByRole('menuitemradio', { name: `Heading ${number}` });
    expect(current.getAttribute('aria-checked')).toBe('true');
    expect(current.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('menuitemradio', { name: 'Paragraph' }).getAttribute('aria-checked')).toBe('false');
    smaller.view.unmount();
  }
});

test('does not mark Paragraph current in a code block', async () => {
  const { editor } = await show('Code');
  selectAllIn(editor);
  fireEvent.click(await screen.findByRole('button', { name: 'Code block' }));
  await waitFor(() => { expect(editor.querySelector('pre')).not.toBeNull(); });
  const heading = screen.getByRole('button', { name: 'Heading' });
  expect(heading.getAttribute('aria-pressed')).toBe('false');
  fireEvent.pointerDown(heading, { button: 0, pointerType: 'mouse' });
  expect((await screen.findByRole('menuitemradio', { name: 'Paragraph' })).getAttribute('aria-checked')).toBe('false');
  expect(screen.getByRole('menuitemradio', { name: 'Heading 1' }).getAttribute('aria-checked')).toBe('false');
});

test('Escape in the heading menu or link popover leaves the unchanged editor open, and link keys ignore IME composition', async () => {
  const { editor, onClose } = await show('Example');
  fireEvent.click(await screen.findByRole('button', { name: 'Link' }));
  const field = await screen.findByLabelText('Link address');
  expect(fireEvent.keyDown(field, { key: 'Escape', isComposing: true })).toBe(true);
  expect(screen.getByLabelText('Link address')).toBe(field);
  expect(onClose).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(field, { key: 'Enter', isComposing: true })).toBe(false);
  fireEvent.keyDown(field, { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByLabelText('Link address')).toBeNull(); });
  expect(onClose).not.toHaveBeenCalled();
  expect(editor.isConnected).toBe(true);

  const heading = screen.getByRole('button', { name: 'Heading' });
  fireEvent.pointerDown(heading, { button: 0, pointerType: 'mouse' });
  const choice = await screen.findByRole('menuitemradio', { name: 'Heading 2' });
  fireEvent.keyDown(choice, { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByRole('menuitemradio', { name: 'Heading 2' })).toBeNull(); });
  expect(onClose).not.toHaveBeenCalled();
  expect(editor.isConnected).toBe(true);
});

test('Ctrl+Enter in the portaled link field does not save the description', async () => {
  const { editor, onSave, onClose } = await show('Example');
  selectAllIn(editor);
  paste(editor, '', 'Changed');
  await waitFor(() => { expect(busy()).toBe('false'); });
  fireEvent.click(await screen.findByRole('button', { name: 'Link' }));
  const field = await screen.findByLabelText('Link address');
  fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
  expect(onSave).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

test('closes an open heading menu and link popover when editing becomes disabled', async () => {
  const plain = await show('Plain');
  const heading = await screen.findByRole('button', { name: 'Heading' });
  fireEvent.pointerDown(heading, { button: 0, pointerType: 'mouse' });
  await screen.findByRole('menuitemradio', { name: 'Heading 2' });
  plain.view.rerender(<DescriptionEditor initialText="Plain" isDisabled onSave={vi.fn()} onClose={vi.fn()} onCancel={vi.fn()} />);
  await waitFor(() => { expect(screen.queryByRole('menuitemradio', { name: 'Heading 2' })).toBeNull(); });
  plain.view.unmount();

  const linked = await show('Plain');
  fireEvent.click(await screen.findByRole('button', { name: 'Link' }));
  await screen.findByLabelText('Link address');
  linked.view.rerender(<DescriptionEditor initialText="Plain" isDisabled onSave={vi.fn()} onClose={vi.fn()} onCancel={vi.fn()} />);
  await waitFor(() => { expect(screen.queryByLabelText('Link address')).toBeNull(); });
});

test('moves through the formatting bar with arrow keys and keeps one tab stop', async () => {
  await show('text');
  const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });
  const buttons = within(toolbar).getAllByRole('button');
  expect(buttons.map((button) => button.tabIndex)).toEqual([0, ...buttons.slice(1).map(() => -1)]);
  const heading = buttons[0];
  const bold = buttons[1];
  const last = buttons.at(-1);
  if (!heading || !bold || !last) throw new Error('The toolbar is missing controls.');
  heading.focus();
  fireEvent.keyDown(heading, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(bold);
  expect([heading.tabIndex, bold.tabIndex]).toEqual([-1, 0]);
  fireEvent.keyDown(bold, { key: 'End' });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: 'Home' });
  expect(document.activeElement).toBe(heading);
  fireEvent.keyDown(heading, { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(heading);
  expect(fireEvent.keyDown(heading, { key: 'j' })).toBe(true);
  expect(document.activeElement).toBe(heading);
});
