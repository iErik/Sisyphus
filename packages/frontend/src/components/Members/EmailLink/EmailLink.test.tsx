import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { field, noteOf, sendForm } from '../../../testing/forms.ts';
import { renderWithEmail } from '../../../testing/render-with-email.tsx';
import { EmailLink, type LinkEmail } from './EmailLink.tsx';

afterEach(cleanup);

const LABEL = 'Email it (optional)';
const SENT = 'Sent. If it doesn’t arrive, copy the link instead.';

function open({ canEmail = true, ...email }: { canEmail?: boolean | Error } & Partial<LinkEmail> = {}, cache?: QueryClient) {
  const send = vi.fn<LinkEmail['send']>(email.send ?? (() => Promise.resolve()));
  const onFailed = vi.fn();
  const onChange = vi.fn();
  const queryClient = renderWithEmail(
    <EmailLink help="Help" {...email} send={send} onFailed={onFailed} link="https://a.example/invite#secret" onChange={onChange} />,
    canEmail,
    cache,
  );
  return { send, onFailed, onChange, queryClient };
}
const findButton = (name: string) => screen.findByRole('button', { name });

test.each([
  ['can’t send email', false],
  ['doesn’t say whether it can', new Error('Something went wrong.')],
])('shows nothing when the server %s', async (_, canEmail) => {
  const { queryClient } = open({ canEmail });
  await waitFor(() => { expect(queryClient.isFetching()).toBe(0); });
  expect(document.body.textContent).toBe('');
});

test('sends once, then locks the address and keeps the focus', async () => {
  const sending = Promise.withResolvers<undefined>();
  const { send, onFailed, onChange, queryClient } = open({ send: () => sending.promise });
  const button = await findButton('Send');
  expect([field(LABEL).value, noteOf(LABEL)]).toEqual(['', 'Help']);
  fireEvent.change(field(LABEL), { target: { value: 'noor@example.com' } });
  // Twice before the page can show anything.
  act(() => {
    button.click();
    button.click();
    button.focus();
  });
  expect((await findButton('Sending…')).getAttribute('aria-disabled')).toBe('true');
  expect(field(LABEL).readOnly).toBe(true);
  fireEvent.click(button);
  sending.resolve(undefined);
  await findButton('Sent');
  fireEvent.click(button);
  expect(send.mock.calls).toEqual([['secret', 'noor@example.com']]);
  expect([field(LABEL).readOnly, noteOf(LABEL)]).toEqual([true, SENT]);
  // Screen readers announce what appears inside this.
  expect(screen.getByText(SENT).closest('[aria-live=polite]')).not.toBeNull();
  expect(document.activeElement).toBe(button);
  expect(onChange.mock.calls).toEqual([['busy'], ['done']]);
  expect(onFailed).not.toHaveBeenCalled();
  const cached = JSON.stringify(queryClient.getMutationCache().getAll().map(({ state }) => state));
  expect(cached).toContain('"status":"success"');
  expect(cached).not.toMatch(/secret|noor/);
  // The function that sends it knows both, so nothing may stay after the window closes.
  cleanup();
  await waitFor(() => { expect(queryClient.getMutationCache().getAll()).toEqual([]); });
});

test('can send another link while an earlier email is still on its way', async () => {
  const sending = Promise.withResolvers<undefined>();
  const { queryClient } = open({ address: 'ada@example.com', send: () => sending.promise });
  fireEvent.click(await findButton('Send'));
  await findButton('Sending…');
  // Someone leaves the page, comes back and opens another window.
  cleanup();
  const { send } = open({ address: 'grace@example.com' }, queryClient);
  fireEvent.click(await findButton('Send'));
  await findButton('Sent');
  expect(send).toHaveBeenCalledOnce();
  // The server isn't asked again whether it can send email.
  expect(queryClient.getQueryState(['can-email-links'])?.dataUpdateCount).toBe(1);
  sending.resolve(undefined);
  cleanup();
  await waitFor(() => { expect(queryClient.getMutationCache().getAll()).toEqual([]); });
});

test('sends nothing until there is a full address', async () => {
  const { send } = open();
  const button = await findButton('Send');
  expect(button.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button);
  expect(noteOf(LABEL)).toBe('Help');
  // A screen reader reads the field when it gets the focus, so the error has to be there by then.
  const onFocus = vi.fn(() => noteOf(LABEL));
  field(LABEL).addEventListener('focus', onFocus);
  sendForm({ [LABEL]: 'noor' }, 'Send');
  expect(onFocus).toHaveReturnedWith('Enter a full email address, like name@example.com');
  expect(noteOf(LABEL)).toBe('Enter a full email address, like name@example.com');
  expect(document.activeElement).toBe(field(LABEL));
  expect(send).not.toHaveBeenCalled();
  sendForm({ [LABEL]: 'noor@example.com' }, 'Send');
  await findButton('Sent');
});

test('says why it failed, and can try again with another address', async () => {
  const send = vi.fn(() => Promise.resolve()).mockRejectedValueOnce(new Error('It failed.'));
  const { onFailed, onChange } = open({ send });
  await findButton('Send');
  sendForm({ [LABEL]: 'nor@example.com' }, 'Send');
  await findButton('Try again');
  expect(noteOf(LABEL)).toBe('It failed.');
  expect(onFailed).toHaveBeenCalledOnce();
  expect(onChange).toHaveBeenLastCalledWith('not-yet');
  sendForm({ [LABEL]: 'noor@example.com' }, 'Try again');
  await findButton('Sent');
  expect(noteOf(LABEL)).toBe(SENT);
});

test('never lets anyone change an address that is given', async () => {
  const { send } = open({ address: 'grace@example.com' });
  await findButton('Send');
  expect([field(LABEL).value, field(LABEL).readOnly]).toEqual(['grace@example.com', true]);
  // The button takes the place of the lock.
  expect(document.querySelector('svg')).toBeNull();
  fireEvent.click(await findButton('Send'));
  await findButton('Sent');
  expect(send).toHaveBeenCalledWith('secret', 'grace@example.com');
});
