import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { pressEscape } from '../../../testing/dialogs.ts';
import { renderWithEmail } from '../../../testing/render-with-email.tsx';
import { OneTimeLink } from './OneTimeLink.tsx';

afterEach(cleanup);

function open(send?: () => Promise<unknown>) {
  const onClose = vi.fn();
  const email = { address: 'ada@example.com', help: 'Help', send: send ?? vi.fn(), onFailed: vi.fn() };
  const texts = { title: 'Ready', description: 'Send it', label: 'Link', link: 'https://a.example/#b' };
  renderWithEmail(<OneTimeLink {...texts} email={email} onClose={onClose} />, send !== undefined);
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

test('waits until the link is emailed, and then closes in every way', async () => {
  const sending = Promise.withResolvers<undefined>();
  const { onClose, dialog } = open(() => sending.promise);
  const done = screen.getByRole('button', { name: 'Done' });
  const lookBefore = done.className;
  fireEvent.click(await screen.findByRole('button', { name: 'Send' }));
  await screen.findByRole('button', { name: 'Sending…' });
  expect(done.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(done);
  pressEscape(dialog);
  expect(onClose).not.toHaveBeenCalled();
  sending.resolve(undefined);
  await screen.findByRole('button', { name: 'Sent' });
  expect(done.getAttribute('aria-disabled')).toBe('false');
  expect(done.className).not.toBe(lookBefore);
  pressEscape(dialog);
  fireEvent.click(done);
  expect(onClose).toHaveBeenCalledTimes(2);
});

test('still copies the link while an email is being sent and after it failed, and then closes', async () => {
  const execCommand = vi.fn(() => true);
  Object.assign(document, { execCommand });
  const sending = Promise.withResolvers<undefined>();
  const { onClose, dialog } = open(() => sending.promise);
  fireEvent.click(await screen.findByRole('button', { name: 'Send' }));
  await screen.findByRole('button', { name: 'Sending…' });
  fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
  await screen.findByRole('button', { name: 'Copied' });
  pressEscape(dialog);
  expect(onClose).not.toHaveBeenCalled();
  sending.reject(new Error('It failed.'));
  await screen.findByRole('button', { name: 'Try again' });
  fireEvent.click(screen.getByRole('button', { name: 'Copied' }));
  expect(execCommand).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalledOnce();
});
