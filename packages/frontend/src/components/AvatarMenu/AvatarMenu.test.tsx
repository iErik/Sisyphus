import { fireEvent, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { openAvatarMenu } from '../../testing/avatar-menu.ts';
import { ADA, errorResponse, mockFetch, openApp, server } from '../../testing/open-app.tsx';

const post = mockFetch();

/** Opens the menu on a page that asks the server for nothing else. */
async function open() {
  openApp('/nowhere');
  return openAvatarMenu();
}

test('shows who is signed in', async () => {
  await open();
  expect(screen.getByRole('menu').textContent).toBe('Adaada@example.comSign out');
});

test.each([
  ['ada', 'A'],
  ['Ada Lovelace', 'AL'],
  ['Ada King of Lovelace', 'AL'],
  ['🪨 Émile', '🪨É'],
  // Letters and flags that are made of several parts.
  ['e\u0301mile 🇯🇵', 'E\u0301🇯🇵'],
  ['👩‍🚀 Ada', '👩‍🚀A'],
])('shortens %s to %s', async (name, initials) => {
  server.account = { ...ADA, name };
  openApp('/nowhere');
  const button = await screen.findByRole('button', { name: `${initials}, account menu for ${name}` });
  expect(button.textContent).toBe(initials);
});

test('signs out once, however often someone clicks', async () => {
  post.mockReturnValue(new Promise(() => undefined));
  const signOut = await open();
  fireEvent.click(signOut);
  fireEvent.click(signOut);
  await screen.findByText('Signing out…');
  fireEvent.click(signOut);
  expect(post.mock.calls.map(([url]) => (url as URL).pathname)).toEqual(['/auth/sign-out']);
});

test('stays open while signing out, and says why it failed, until it is closed', async () => {
  let fail!: () => void;
  const error = errorResponse(500, 'INTERNAL_ERROR', 'Something went wrong.');
  post.mockReturnValue(new Promise((resolve) => (fail = () => { resolve(error); })));
  fireEvent.click(await open());
  await screen.findByText('Signing out…');
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  fail();
  expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong.');
  expect(screen.getByRole('menuitem').textContent).toContain('Sign out');

  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  await openAvatarMenu();
  expect(screen.queryByRole('alert')).toBeNull();
});
