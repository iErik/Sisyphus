import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { openAvatarMenu } from '../../testing/avatar-menu.ts';
import { ADA, mockFetch, openApp, server } from '../../testing/open-app.tsx';

const post = mockFetch();
const NAME = 'Sisyphus 1.2.3 · Source code (opens in a new tab)';

afterEach(() => {
  vi.useRealTimers();
});

/** Opens a page with a card, and waits until its form is there. */
async function openSignIn() {
  server.account = null;
  openApp('/sign-in');
  return screen.findByRole('button', { name: 'Sign in' });
}

function expectLink(link: HTMLElement) {
  expect(link.getAttribute('href')).toBe('https://git.example.com/fork');
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
}

test('links to the source code under a card and in the avatar menu', async () => {
  await openSignIn();
  expectLink(await screen.findByRole('link', { name: NAME }));
  cleanup();
  server.account = ADA;
  openApp('/nowhere');
  await openAvatarMenu();
  expectLink(await screen.findByRole('menuitem', { name: NAME }));
});

test('is left out when the server fails to say, and people can still sign in and out', async () => {
  server.info = undefined;
  post.mockImplementation(() => Promise.resolve(Response.json({ account: ADA })));
  const button = await openSignIn();
  expect(screen.queryByText(/Source code/)).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: ADA.email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'push the boulder up' } });
  fireEvent.click(button);

  const signOut = await openAvatarMenu();
  expect(screen.getAllByRole('menuitem').map(({ textContent }) => textContent)).toEqual([
    'Settings',
    'Members',
    'Sign out',
  ]);
  expect(screen.getAllByRole('separator')).toHaveLength(2);
  server.account = null;
  fireEvent.click(signOut);
  await screen.findByRole('button', { name: 'Sign in' });
});

test('shows the new version when the menu opens after an update', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  openApp('/nowhere');
  await openAvatarMenu();
  await screen.findByRole('menuitem', { name: NAME });
  server.info = { version: '1.3.0', sourceUrl: 'https://git.example.com/fork' };
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await openAvatarMenu();
  await new Promise((resolve) => setTimeout(resolve, 20));
  screen.getByRole('menuitem', { name: NAME });

  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  vi.setSystemTime(Date.now() + 61_000);
  await openAvatarMenu();
  await screen.findByRole('menuitem', { name: /^Sisyphus 1\.3\.0/ });
});
