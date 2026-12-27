import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { pressEscape } from '../../../testing/dialogs.ts';
import { OneTimeLink } from './OneTimeLink.tsx';

afterEach(cleanup);

function open() {
  const onClose = vi.fn();
  render(<OneTimeLink title="Ready" description="Send it" label="Link" link="https://a.example/#b" onClose={onClose} />);
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Link' });
  return { onClose, field, dialog: screen.getByRole<HTMLDialogElement>('dialog') };
}

test('closes at Escape only once the whole link is copied, also by hand', () => {
  const { onClose, field, dialog } = open();
  field.setSelectionRange(0, 5);
  fireEvent.copy(field);
  pressEscape(dialog);
  expect(onClose).not.toHaveBeenCalled();
  field.select();
  fireEvent.copy(field);
  expect(screen.getByRole('status').textContent).toBe('The link is copied.');
  pressEscape(dialog);
  expect(onClose).toHaveBeenCalledOnce();
});

test.each([
  ['refuses to copy', () => false],
  ['fails to copy', () => { throw new Error('no'); }],
  ['has no way to copy', undefined],
])('says so when the browser %s, and leaves the link selected', async (_, execCommand) => {
  Object.assign(document, { execCommand });
  const { onClose, field } = open();
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  expect((await screen.findByText(/^Your browser didn’t copy it/)).closest('[role=alert]')).not.toBeNull();
  expect(document.activeElement).toBe(field);
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
  expect(screen.queryByText('Copied')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalledOnce();
});
