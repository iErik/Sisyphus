import { dehydrate, QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import '../../../testing/dialogs.ts';
import { answerMembersPage, type Answer } from '../../../testing/members-page.ts';
import { noteOf } from '../../../testing/forms.ts';
import { mockFetch, openApp } from '../../../testing/open-app.tsx';

const fetchMock = mockFetch();
afterEach(() => { vi.restoreAllMocks(); });

const NEVER = new Promise<object>(() => undefined);
const GRACE = { name: 'Grace', email: 'grace@example.com', role: 'MEMBER' };
const PEOPLE = { data: { accounts: [{ name: 'Ada', email: 'ada@example.com', role: 'ADMIN' }, GRACE] } };
const inHours = (hours: number) => new Date(Date.now() + (hours + 0.5) * 60 * 60 * 1000).toISOString();
const linkOf = (email: string) => ({ id: `new-${email}`, email, expiresAt: inHours(23) });
const OLD = { id: 'old', email: GRACE.email, expiresAt: inHours(5) };
const NEW = linkOf(GRACE.email);
const list = (...resetLinks: object[]) => ({ data: { resetLinks } });
const created = (resetLink: object) =>
  ({ data: { createResetLink: { link: 'https://sisyphus.example.com/reset#secret', resetLink } } });
const refusal = (code: string, message: string) => ({ errors: [{ message, extensions: { code } }] });

/** Opens the page. Its first request for the reset links gets the first of `links`, and so on. */
async function openPage({ links, ...answers }: { links: Answer[]; create?: Answer; revoke?: Answer; email?: Answer }) {
  const sent: object[] = [];
  answerMembersPage(fetchMock, (name, variables) => {
    if (name === 'Accounts') return PEOPLE;
    if (name === 'ResetLinks') return links.shift() ?? NEVER;
    if (name === 'CanEmailLinks') return { data: { canEmailLinks: answers.email !== undefined } };
    if (!name.endsWith('ResetLink')) return undefined;
    sent.push({ name, ...variables });
    return { CreateResetLink: answers.create, RevokeResetLink: answers.revoke, EmailResetLink: answers.email }[name];
  });
  openApp('/members');
  await findButton();
  return { sent };
}
const findButton = (name = 'Grace') => screen.findByRole('button', { name: new RegExp(`^Actions for ${name},`) });
const item = (name: string) => screen.getByRole('menuitem', { name });

async function openMenu(name?: string) {
  fireEvent.keyDown(await findButton(name), { key: 'Enter' });
  return screen.getAllByRole('menuitem').map(({ textContent }) => textContent);
}
const comeBackToTab = () => {
  act(() => void window.dispatchEvent(new Event('visibilitychange')));
};

test('creates and lists one link, however often someone presses, and forgets it', async () => {
  const mount = vi.spyOn(QueryClient.prototype, 'mount');
  const create = Promise.withResolvers<object>();
  const { sent } = await openPage({ links: [list()], create: create.promise });
  expect(await openMenu()).toEqual(['Create reset link']);
  const button = item('Create reset link');
  // Twice before the page can show anything.
  act(() => {
    button.click();
    button.click();
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Creating reset link…' }));
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  create.resolve(created(NEW));

  const field = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Reset link' });
  expect(field.value).toContain('#secret');
  expect(sent).toEqual([{ name: 'CreateResetLink', email: GRACE.email }]);
  const dialog = screen.getByRole('dialog', { name: 'Reset link for Grace' });
  expect(dialog.textContent).toContain('Their current password');
  expect(screen.queryByRole('menu')).toBeNull();
  // Before the server answers with the new list.
  expect(screen.getByText('Reset link expires in 23 hours').closest('li')?.textContent).toContain('Grace');

  const isIdle = () => mount.mock.contexts.every((client) => (client as QueryClient).isMutating() === 0);
  await waitFor(() => {
    expect(isIdle()).toBe(true);
  });
  const cached = mount.mock.contexts.map((client) =>
    dehydrate(client as QueryClient, { shouldDehydrateMutation: () => true, shouldDehydrateQuery: () => true }));
  expect(JSON.stringify(cached)).toContain('create-reset-link');
  const stored = JSON.stringify([cached, Object.entries(localStorage), Object.entries(sessionStorage), window.location.href]);
  expect(stored).not.toContain('secret');
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(await findButton());
  expect(document.documentElement.outerHTML).not.toContain('secret');
  expect(await openMenu()).toEqual(['Replace reset link', 'Revoke reset link']);
});

test('emails a link to the address of the account, and refreshes the list when that fails', async () => {
  const email = refusal('RESET_LINK_REVOKED', 'This reset link has been revoked.');
  const { sent } = await openPage({ links: [list(), list(NEW), list()], create: created(NEW), email });
  await openMenu();
  fireEvent.click(item('Create reset link'));
  await screen.findByText('Reset link expires in 23 hours');
  const button = await screen.findByRole('button', { name: 'Send' });
  expect(noteOf('Email it (optional)')).toBe('The address of their account.');
  fireEvent.click(button);
  await screen.findByRole('button', { name: 'Try again' });
  expect(noteOf('Email it (optional)')).toBe('This reset link has been revoked.');
  expect(sent.at(-1)).toEqual({ name: 'EmailResetLink', token: 'secret' });
  await waitFor(() => {
    expect(screen.queryByText(/^Reset link expires/)).toBeNull();
  });
});

test('replaces a link, also while an older list is on its way', async () => {
  const older = Promise.withResolvers<object>();
  await openPage({ links: [list(OLD), older.promise], create: created(NEW) });
  screen.getByText('Reset link expires in 5 hours');
  comeBackToTab();
  await openMenu();
  fireEvent.click(item('Replace reset link'));
  await screen.findByRole('dialog', { name: 'Reset link for Grace' });
  older.resolve(list(OLD));
  await new Promise((resolve) => setTimeout(resolve, 50));
  screen.getByText('Reset link expires in 23 hours');
  expect(screen.queryByText('Reset link expires in 5 hours')).toBeNull();
});

test('lists a link whose answer comes after someone left the page', async () => {
  const create = Promise.withResolvers<object>();
  const { sent } = await openPage({ links: [list()], create: create.promise });
  await openMenu();
  fireEvent.click(item('Create reset link'));
  await screen.findByText('Creating reset link…');
  const goTo = (path: string) => {
    act(() => {
      window.history.pushState(null, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
  };
  goTo('/nowhere');
  await waitFor(() => {
    expect(screen.queryByText('Grace')).toBeNull();
  });
  goTo('/members');
  await openMenu();
  fireEvent.click(item('Creating reset link…'));
  create.resolve(created(NEW));
  await screen.findByText('Reset link expires in 23 hours');
  expect(sent).toHaveLength(1);
  expect(document.documentElement.outerHTML).not.toContain('secret');
});

test('says in the menu why it created no link, and refreshes the list', async () => {
  const create = Promise.withResolvers<object>();
  await openPage({ links: [list(), list(NEW)], create: create.promise });
  await openMenu();
  fireEvent.click(item('Create reset link'));
  await screen.findByText('Creating reset link…');
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  create.resolve(refusal('NOT_FOUND', 'There is no account.'));
  expect((await screen.findByRole('alert')).textContent).toBe('There is no account.');
  await screen.findByRole('menuitem', { name: /^Replace/ });
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await openMenu();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('speaks of “your” link when admins create or revoke their own', async () => {
  const link = linkOf('ada@example.com');
  await openPage({ links: [list()], create: created(link) });
  await openMenu('Ada');
  fireEvent.click(item('Create reset link'));
  const dialog = await screen.findByRole('dialog', { name: 'Your reset link' });
  expect(dialog.textContent).toContain('It works once, for 24 hours. Your current password');
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await openMenu('Ada');
  fireEvent.click(item('Revoke reset link'));
  expect(screen.getByRole('dialog').textContent).toContain('Your link stops working right away.');
});

async function revoke() {
  await openMenu();
  fireEvent.click(item('Revoke reset link'));
  const dialog = screen.getByRole('dialog', { name: 'Revoke this reset link?' });
  expect(dialog.textContent).toContain('Grace’s link stops working right away.');
}
const confirm = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Revoke link' }));
};

test('revokes a link once someone confirms', async () => {
  const { sent } = await openPage({ links: [list(OLD)], revoke: { data: { revokeResetLink: { id: 'old' } } } });
  await revoke();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.activeElement).toBe(await findButton());
  expect(sent).toEqual([]);
  await revoke();
  confirm();
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  expect(sent).toEqual([{ name: 'RevokeResetLink', id: 'old' }]);
  expect(document.activeElement).toBe(await findButton());
  // Before the server answers with the new list.
  expect(screen.queryByText(/^Reset link expires/)).toBeNull();
});

test('says that a newer link may still work, and keeps showing it', async () => {
  const revoked = refusal('RESET_LINK_REVOKED', 'This reset link has been revoked.');
  const latest = Promise.withResolvers<object>();
  await openPage({ links: [list(OLD), list(NEW), latest.promise], revoke: revoked });
  await revoke();
  comeBackToTab();
  await screen.findByText('Reset link expires in 23 hours');
  confirm();
  expect((await screen.findByRole('alert')).textContent).toContain('If there’s a newer one, it still works.');
  screen.getByText('Reset link expires in 23 hours');
  latest.resolve(list());
  await waitFor(() => {
    expect(screen.queryByText(/^Reset link expires/)).toBeNull();
  });
});

test('takes a used link off the list, and says so', async () => {
  await openPage({ links: [list(OLD)], revoke: refusal('RESET_LINK_USED', 'It has been used.') });
  await revoke();
  confirm();
  expect((await screen.findByRole('alert')).textContent).toBe('It has been used.');
  expect(screen.queryByText(/^Reset link expires/)).toBeNull();
});
