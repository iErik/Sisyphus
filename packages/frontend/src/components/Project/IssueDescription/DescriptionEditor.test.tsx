import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { DescriptionEditor, type DescriptionEditorProps } from './DescriptionEditor.tsx';
import { canEditInMilkdown } from './MarkdownSafety.ts';

beforeAll(async () => {
  await import('./MilkdownDescription.tsx');
  await canEditInMilkdown('');
}, 30_000);
afterEach(cleanup);

const UNSAFE = 'Text\n\n[unused]: https://example.com';

async function open(props: Partial<DescriptionEditorProps> = {}) {
  const onSave = vi.fn<DescriptionEditorProps['onSave']>().mockResolvedValue();
  const onClose = vi.fn();
  const onCancel = vi.fn();
  const onChange = vi.fn();
  render(
    <DescriptionEditor
      initialText={UNSAFE}
      onSave={onSave}
      onClose={onClose}
      onCancel={onCancel}
      onChange={onChange}
      {...props}
    />,
  );
  const textarea = await screen.findByRole('textbox', { name: 'Description' }, { timeout: 5000 });
  return { onSave, onClose, onCancel, onChange, textarea };
}

test('opens Markdown the editor would damage as plain text and saves a change', async () => {
  const { onSave, onChange, textarea } = await open();
  expect(textarea.tagName).toBe('TEXTAREA');
  expect(screen.getByText(/shown as plain text/i)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  fireEvent.change(textarea, { target: { value: 'Changed' } });
  expect(onChange).toHaveBeenCalledWith('Changed');
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => {
    expect(onSave).toHaveBeenCalledWith('Changed');
  });
});

test('saves with Ctrl+Enter and ⌘+Enter, and never without a change', async () => {
  const { onSave, textarea } = await open();
  fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(textarea, { target: { value: 'One' } });
  fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });
  await waitFor(() => {
    expect(onSave).toHaveBeenCalledWith('One');
  });
  fireEvent.change(textarea, { target: { value: 'Two' } });
  fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true });
  await waitFor(() => {
    expect(onSave).toHaveBeenCalledWith('Two');
  });
});

test('Escape closes only when nothing changed, and Cancel always discards', async () => {
  const { onCancel, onClose, textarea } = await open();
  fireEvent.keyDown(textarea, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onCancel).not.toHaveBeenCalled();
  fireEvent.change(textarea, { target: { value: 'Changed' } });
  fireEvent.keyDown(textarea, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onCancel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
});

test('keeps the text and shows why when saving fails', async () => {
  const onSave = vi.fn<DescriptionEditorProps['onSave']>().mockRejectedValue(
    new Error('Someone changed this description in the meantime.'),
  );
  const { textarea } = await open({ onSave });
  fireEvent.change(textarea, { target: { value: 'New text' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    expect.stringContaining('Someone changed this description in the meantime.'),
  );
  expect(textarea).toHaveProperty('value', 'New text');
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
});

test('explains a description that is too long, and disables saving when it cannot be edited', async () => {
  const { onSave, textarea } = await open();
  fireEvent.change(textarea, { target: { value: 'x'.repeat(100_001) } });
  expect(screen.getByText(/up to 100,000 characters/i)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });
  expect(onSave).not.toHaveBeenCalled();
  cleanup();
  const disabled = await open({ isDisabled: true });
  expect(disabled.textarea).toHaveProperty('readOnly', true);
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
});

test('shows the rich editor for safe Markdown, with nothing saved yet', async () => {
  const onSave = vi.fn<DescriptionEditorProps['onSave']>().mockResolvedValue();
  const onClose = vi.fn();
  render(
    <DescriptionEditor
      initialText="Hello **world**"
      onSave={onSave}
      onClose={onClose}
      onCancel={vi.fn()}
    />,
  );
  const editor = await screen.findByRole('textbox', { name: 'Description' }, { timeout: 5000 });
  expect(editor.getAttribute('contenteditable')).toBe('true');
  expect(editor.querySelector('strong')?.textContent).toBe('world');
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});
