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
  expect(screen.getByRole('menu').textContent).toBe(
    'Adaada@example.comSettingsMembersSign outSisyphus 1.2.3 · Source code (opens in a new tab)',
  );
});

test('names its button after the initials that it shows, and the person', async () => {
  server.account = { ...ADA, name: 'Ada Lovelace' };
  openApp('/nowhere');
  const button = await screen.findByRole('button', { name: 'AL, account menu for Ada Lovelace' });
  expect(button.textContent).toBe('AL');
});

test.each(['Settings', 'Members'])('leads to the page %s', async (name) => {
  await open();
  fireEvent.click(screen.getByRole('menuitem', { name }));
  await screen.findByRole('heading', { name });
  expect(window.location.pathname).toBe(`/${name.toLowerCase()}`);
  expect(screen.queryByRole('menu')).toBeNull();
});

test('signs out once, however often someone clicks', async () => {
  post.mockReturnValue(new Promise(() => undefined));
  const signOut = await open();
  fireEvent.click(signOut);
  fireEvent.click(signOut);
  await screen.findByText('Signing out…');
  fireEvent.click(signOut);
  // Nor does it go anywhere else meanwhile.
  fireEvent.click(screen.getByRole('menuitem', { name: 'Members' }));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(window.location.pathname).toBe('/nowhere');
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
  expect(screen.getByRole('menuitem', { name: /^Sign out/ }).textContent).toContain('Sign out');

  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  await openAvatarMenu();
  expect(screen.queryByRole('alert')).toBeNull();
});
