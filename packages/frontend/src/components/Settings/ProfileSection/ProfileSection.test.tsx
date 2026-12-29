import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { openAvatarMenu } from '../../../testing/avatar-menu.ts';
import { field, noteOf, sendForm } from '../../../testing/forms.ts';
import { ADA, errorResponse, mockFetch, openApp, readQuery, server } from '../../../testing/open-app.tsx';
import { listenToOtherTabs } from '../../../utils/other-tabs.ts';

const fetchMock = mockFetch();
const SAVE = 'Save changes';
const saved = (name: string) => Response.json({ data: { changeMyName: { name, email: ADA.email } } });
const sent = () => fetchMock.mock.calls.map(([, init]) => readQuery(init).variables);
const type = (value: string) => fireEvent.change(field('Name'), { target: { value } });
const button = (name = SAVE) => screen.getByRole('button', { name });
const isGrey = () => button().getAttribute('aria-disabled') === 'true';

let stopListening: (() => void) | undefined;
afterEach(() => stopListening?.());

async function openSettings() {
  openApp('/settings');
  await screen.findByRole('heading', { name: 'Settings' });
}

test('saves a new name once, says so, and tells the avatar menu and the other tabs', async () => {
  const heard = vi.fn();
  stopListening = listenToOtherTabs(heard);
  const answer = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(answer.promise);
  await openSettings();
  expect(field('Name').value).toBe('Ada');
  sendForm({ Name: ' Ada King ' }, SAVE);
  fireEvent.click(button());
  fireEvent.click(await screen.findByRole('button', { name: 'Saving…' }));
  expect(noteOf('Name')).toBeUndefined();
  expect(sent()).toEqual([{ name: ' Ada King ' }]);

  answer.resolve(saved('Ada King'));
  await screen.findByRole('button', { name: 'AK, account menu for Ada King' });
  await waitFor(() => {
    expect(noteOf('Name')).toBe('Saved');
  });
  expect(field('Name').value).toBe('Ada King');
  expect(isGrey()).toBe(true);
  await waitFor(() => {
    expect(heard.mock.calls).toEqual([[{ ...ADA, name: 'Ada King' }]]);
  });
  type('Ada');
  expect(noteOf('Name')).toBeUndefined();
});

test('has nothing to save until the name is different', async () => {
  await openSettings();
  expect(isGrey()).toBe(true);
  type(' Ada ');
  expect(isGrey()).toBe(true);
  fireEvent.click(button());
  type('Ada K');
  expect(isGrey()).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each([
  ['   ', 'Enter your name'],
  ['x'.repeat(101), 'Use up to 100 characters, on one line'],
])('shows what is wrong with the name %j, until someone changes it', async (name, error) => {
  await openSettings();
  sendForm({ Name: name }, SAVE);
  expect(noteOf('Name')).toBe(error);
  expect(document.activeElement).toBe(field('Name'));
  expect(fetchMock).not.toHaveBeenCalled();
  type('Ada K');
  expect(noteOf('Name')).toBeUndefined();
});

test('says why saving failed, keeps what someone typed, and can try again', async () => {
  await openSettings();
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  sendForm({ Name: 'Ada King' }, SAVE);
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  expect(field('Name').value).toBe('Ada King');
  // An old error would be announced again when someone goes back to their name and types on.
  type('Ada');
  type('Ada King');
  expect(screen.queryByRole('alert')).toBeNull();
  fetchMock.mockResolvedValueOnce(saved('Ada King'));
  fireEvent.click(button());
  await waitFor(() => {
    expect(noteOf('Name')).toBe('Saved');
  });
  expect(screen.queryByRole('alert')).toBeNull();
});

test('keeps what someone types while the name before it is saved', async () => {
  const answer = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(answer.promise);
  await openSettings();
  sendForm({ Name: 'Ada King' }, SAVE);
  await screen.findByText('Saving…');
  type('Ada King-Noel');
  answer.resolve(saved('Ada King'));
  await screen.findByRole('button', { name: /for Ada King$/ });
  expect(field('Name').value).toBe('Ada King-Noel');
  expect(noteOf('Name')).toBeUndefined();
  expect(isGrey()).toBe(false);
});

test('still says that it is saving when someone comes back to the page', async () => {
  const answer = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(answer.promise);
  await openSettings();
  sendForm({ Name: 'Ada King' }, SAVE);
  await screen.findByText('Saving…');
  fetchMock.mockReturnValue(new Promise(() => undefined));
  for (const name of ['Members', 'Settings']) {
    await openAvatarMenu();
    fireEvent.click(screen.getByRole('menuitem', { name }));
    await screen.findByRole('heading', { name });
  }
  screen.getByText('Saving…');
  answer.resolve(saved('Ada King'));
  await screen.findByText(SAVE);
  expect(field('Name').value).toBe('Ada King');
});

test("doesn't wait for a request that isn't its own", async () => {
  await openSettings();
  fetchMock.mockReturnValue(new Promise(() => undefined));
  fireEvent.click(await openAvatarMenu());
  await screen.findByText('Signing out…');
  type('Ada King');
  // The open menu hides the page from screen readers, but not from the mouse.
  fireEvent.click(screen.getByRole('button', { name: SAVE, hidden: true }));
  await screen.findByText('Saving…');
});

test('leads to sign-in when the session ended meanwhile, without showing an error first', async () => {
  await openSettings();
  const answerNow = fetch;
  const check = Promise.withResolvers<Response>();
  vi.stubGlobal('fetch', (url: URL, init?: RequestInit) =>
    url.pathname === '/auth/session' ? check.promise : answerNow(url, init),
  );
  fetchMock.mockResolvedValueOnce(errorResponse(401, 'NOT_SIGNED_IN', 'Sign in to do this.'));
  sendForm({ Name: 'Ada King' }, SAVE);
  await screen.findByRole('button', { name: 'Saving…' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(noteOf('Name')).toBeUndefined();
  button('Saving…');

  vi.stubGlobal('fetch', answerNow);
  server.account = null;
  check.resolve(Response.json({ account: null }));
  await screen.findByText('Your session has ended. Sign in to continue.');
  expect(window.location.search).toBe('?return=%2Fsettings');
});
