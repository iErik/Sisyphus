import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { pressEscape } from '../../../testing/dialogs.ts';
import { field, noteOf, sendForm } from '../../../testing/forms.ts';
import { answerMembersPage, type Answer } from '../../../testing/members-page.ts';
import { mockFetch, openApp, server } from '../../../testing/open-app.tsx';

const fetchMock = mockFetch();
const DAY = 24 * 60 * 60 * 1000;
const NOTE = 'Note (optional)';
const EMAIL = 'Email it (optional)';
const ANA = { id: '1', note: 'Ana, design', role: 'ADMIN', expiresAt: new Date(Date.now() + 7 * DAY) };
const CREATED = { data: { createInvite: { link: 'https://sisyphus.example.com/invite#secret', invite: ANA } } };
const refusal = (code: string, message: string) => ({ errors: [{ message, extensions: { code } }] });
const list = (...invites: object[]) => ({ data: { invites } });
const NEVER = new Promise<object>(() => undefined);

/** Opens the window. The page's first request for the invites gets the first of `invites`, and so on. */
async function openWindow({ create = CREATED, invites = [list(), NEVER] }: { create?: Answer; invites?: Answer[] }) {
  const sent: object[] = [];
  answerMembersPage(fetchMock, (name, variables) => {
    if (name === 'Invites') return invites.shift();
    if (name !== 'CreateInvite') return undefined;
    sent.push(variables);
    return create;
  });
  openApp('/members?invite=true');
  const dialog = await screen.findByRole<HTMLDialogElement>('dialog', { name: 'Invite someone' });
  return { sent, dialog };
}

test('creates and lists one invite, however often someone presses, and forgets its link', async () => {
  const create = Promise.withResolvers<object>();
  const { sent, dialog } = await openWindow({ create: create.promise });
  await screen.findByText(/^No open invites/);
  fireEvent.click(screen.getByRole('radio', { name: 'Admin' }));
  sendForm({ [NOTE]: ' Ana, design ' }, 'Create link');
  fireEvent.click(screen.getByRole('button', { name: /link/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Creating link…' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  pressEscape(dialog);
  expect(dialog.isConnected && dialog.open).toBe(true);
  expect(sent).toEqual([{ role: 'ADMIN', note: 'Ana, design', expiresAt: expect.any(String) as string }]);
  const { expiresAt } = sent[0] as { expiresAt: string };
  expect((Date.parse(expiresAt) - Date.now()) / DAY).toBeCloseTo(7, 2);

  create.resolve(CREATED);
  const link = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Invite link' });
  expect(link.value).toContain('#secret');
  expect(screen.getByRole('dialog').textContent).toContain('creates one admin account');
  // Before the server answers with the new list.
  screen.getByText('Ana, design');
  expect(window.location.href).not.toContain('secret');
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));
  await screen.findByRole('dialog', { name: 'Invite someone' });
  expect(field(NOTE).value).toBe('');
  expect(document.documentElement.outerHTML).not.toContain('secret');
});

test('lists a new invite, also when an older answer is still on its way', async () => {
  const older = Promise.withResolvers<object>();
  await openWindow({ invites: [older.promise, list(ANA)] });
  sendForm({}, 'Create link');
  await screen.findByRole('dialog', { name: 'Your invite link is ready' });
  older.resolve(list());
  await screen.findByText('Ana, design');
});

test('says next to the note what is wrong with it, and sends nothing', async () => {
  const { sent } = await openWindow({});
  sendForm({ [NOTE]: '🪨'.repeat(101) }, 'Create link');
  expect(noteOf(NOTE)).toBe('Use up to 100 characters, on one line');
  expect(document.activeElement).toBe(field(NOTE));
  expect(sent).toEqual([]);
  sendForm({ [NOTE]: '🪨'.repeat(100) }, 'Create link');
  await screen.findByRole('textbox', { name: 'Invite link' });
});

test('says why the server refused, keeps what was typed, and refreshes the list', async () => {
  const create = refusal('NOT_ALLOWED', 'Only admins can do this.');
  await openWindow({ create, invites: [list(), list(ANA)] });
  sendForm({ [NOTE]: 'Ana' }, 'Create link');
  expect((await screen.findByRole('alert')).textContent).toBe('Only admins can do this.');
  expect(field(NOTE).value).toBe('Ana');
  await screen.findByText('Ana, design');
});

test('leads to sign-in when the session ended in between', async () => {
  await openWindow({ create: refusal('NOT_SIGNED_IN', 'Sign in first.') });
  server.account = null;
  sendForm({}, 'Create link');
  await screen.findByRole('heading', { name: 'Sign in' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(window.location.search).toBe(`?return=${encodeURIComponent('/members?invite=true')}`);
});

test('emails an invite by its token, and refreshes the list when that fails', async () => {
  const sent: object[] = [];
  const emails: Answer[] = [
    refusal('INVITE_REVOKED', 'This invite has been revoked.'), { data: { emailInvite: { id: ANA.id } } },
  ];
  const invites = [list(), list(ANA), list()];
  const canEmail = vi.fn(() => ({ data: { canEmailLinks: true } }));
  answerMembersPage(fetchMock, (name, variables) => {
    if (name === 'CanEmailLinks') return canEmail();
    if (name === 'CreateInvite') return CREATED;
    if (name === 'Invites') return invites.shift();
    if (name !== 'EmailInvite') return undefined;
    sent.push(variables);
    return emails.shift();
  });
  openApp('/members?invite=true');
  const createButton = await screen.findByRole('button', { name: 'Create link' });
  // Before there's a link, so that its window doesn't grow later.
  await waitFor(() => { expect(canEmail).toHaveBeenCalled(); });
  fireEvent.click(createButton);
  await screen.findByText('Ana, design');
  await screen.findByRole('button', { name: 'Send' });
  expect(noteOf(EMAIL)).toBe('Sends the link above to one address.');
  sendForm({ [EMAIL]: 'noor@example.com' }, 'Send');
  await screen.findByRole('button', { name: 'Try again' });
  expect(noteOf(EMAIL)).toBe('This invite has been revoked.');
  await screen.findByText(/^No open invites/);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('button', { name: 'Sent' });
  const request = { token: 'secret', email: 'noor@example.com' };
  expect(sent).toEqual([request, request]);
});
