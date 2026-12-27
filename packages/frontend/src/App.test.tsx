import { focusManager, onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { openAvatarMenu } from './testing/avatar-menu.ts';
import { sendForm } from './testing/forms.ts';
import { ADA, errorResponse, mockFetch, openApp, server, VERSION } from './testing/open-app.tsx';
import { listenToOtherTabs, tellOtherTabs } from './utils/other-tabs.ts';

const GRACE = { ...ADA, id: '2', name: 'Grace' };
const ENDED = 'Your session has ended. Sign in to continue.';
const REFUSED = () => errorResponse(401, 'NOT_SIGNED_IN', 'Sign in first.');

const fetchMock = mockFetch();
afterEach(() => {
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
});

/** Coming back to the window refreshes the data. */
function refresh() {
  act(() => {
    focusManager.setFocused(true);
  });
}

function signInAsGrace() {
  sendForm({ Email: 'grace@example.com', Password: 'push the boulder up' }, 'Sign in');
}

/** An answer of the server that arrives when the test says so. */
function answerLater() {
  let answer!: (response: Response) => void;
  fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  return async (response: Response) => {
    await act(async () => {
      answer(response);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
}

/** Signs out, and waits for the sign-in page. */
async function signOut() {
  server.account = null;
  fetchMock.mockResolvedValueOnce(Response.json({ account: null }));
  fireEvent.click(await openAvatarMenu());
  await screen.findByRole('heading', { name: 'Sign in' });
}

test('sends its queries to the address it was started with', async () => {
  fetchMock.mockResolvedValue(Response.json(VERSION));
  openApp('/', 'https://tracker.example.org:8443');
  await screen.findByText('Connected to Sisyphus 1.2.3');

  expect(fetchMock.mock.calls.map(([address]) => address)).toEqual([
    new URL('https://tracker.example.org:8443/graphql'),
  ]);
});

test('asks the server even when the browser says it is offline', async () => {
  onlineManager.setOnline(false);
  fetchMock.mockResolvedValue(Response.json(VERSION));
  openApp();
  expect(await screen.findByText('Connected to Sisyphus 1.2.3')).toBeDefined();
});

test('leads to sign-in when the session ended, and back without the old data', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ data: { server: { version: 'for Ada' } } }));
  openApp('/?from=here');
  await screen.findByText('Connected to Sisyphus for Ada');

  server.account = null;
  fetchMock.mockResolvedValueOnce(REFUSED());
  refresh();
  await screen.findByText(ENDED);

  fetchMock.mockResolvedValueOnce(Response.json({ account: GRACE }));
  fetchMock.mockReturnValueOnce(new Promise(() => undefined));
  signInAsGrace();
  expect(await screen.findByText('Connecting to the server…')).toBeDefined();
  expect(window.location.search).toBe('?from=here');
});

test('ignores data that arrives after signing out', async () => {
  const answerAda = answerLater();
  openApp('/?from=here');
  await signOut();
  expect(window.location.pathname + window.location.search).toBe('/sign-in');

  fetchMock.mockResolvedValueOnce(Response.json({ account: GRACE }));
  const answerGrace = answerLater();
  signInAsGrace();
  await screen.findByText('Connecting to the server…');
  await answerAda(Response.json({ data: { server: { version: 'for Ada' } } }));
  expect(screen.getByRole('status').textContent).toBe('Connecting to the server…');
  expect(window.location.pathname + window.location.search).toBe('/');
  await answerGrace(Response.json(VERSION));
  await screen.findByText('Connected to Sisyphus 1.2.3');
});

test("doesn't say that the session ended when someone signs out, also after one did", async () => {
  fetchMock.mockResolvedValueOnce(Response.json(VERSION));
  openApp();
  await screen.findByText('Connected to Sisyphus 1.2.3');
  server.account = null;
  fetchMock.mockResolvedValueOnce(REFUSED());
  refresh();
  await screen.findByText(ENDED);

  fetchMock.mockResolvedValueOnce(Response.json({ account: GRACE }));
  fetchMock.mockResolvedValueOnce(Response.json(VERSION));
  signInAsGrace();
  await screen.findByText('Connected to Sisyphus 1.2.3');
  await signOut();
  expect(screen.queryByText(ENDED)).toBeNull();
});

test("doesn't say so when a request is refused while signing out", async () => {
  const answerPage = answerLater();
  openApp();
  const signOutItem = await openAvatarMenu();
  const answerSignOut = answerLater();
  server.account = null;
  fireEvent.click(signOutItem);
  await screen.findByText('Signing out…');
  await answerPage(REFUSED());
  await answerSignOut(Response.json({ account: null }));
  await screen.findByRole('heading', { name: 'Sign in' });
  expect(screen.queryByText(ENDED)).toBeNull();
});

test("doesn't reload the page of the next person when an old check of the session answers late", async () => {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(VERSION)));
  openApp();
  await screen.findByText('Connected to Sisyphus 1.2.3');
  fetchMock.mockResolvedValueOnce(REFUSED());
  const answerCheck = answerLater();
  // Only the next check of the session waits for the test.
  const answerNow = fetch;
  vi.stubGlobal('fetch', (url: URL, init?: RequestInit) => {
    if (url.pathname !== '/auth/session') return answerNow(url, init);
    vi.stubGlobal('fetch', answerNow);
    return fetchMock(url, init);
  });
  refresh();
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  for (const account of [GRACE, ADA]) {
    server.account = account;
    tellOtherTabs(account.id);
    await screen.findByRole('button', { name: new RegExp(`for ${account.name}`) });
    await screen.findByText('Connected to Sisyphus 1.2.3');
  }
  const requests = fetchMock.mock.calls.length;
  await answerCheck(Response.json({ account: null }));
  expect(fetchMock).toHaveBeenCalledTimes(requests);
});

test('drops the data of someone when another tab signs in as someone else', async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ data: { server: { version: 'for Ada' } } }));
  openApp();
  await screen.findByText('Connected to Sisyphus for Ada');

  // Hearing about the same person changes nothing. Messages arrive in order.
  tellOtherTabs(ADA.id);
  server.account = GRACE;
  fetchMock.mockResolvedValueOnce(Response.json(VERSION));
  tellOtherTabs(GRACE.id);
  await screen.findByRole('button', { name: /Grace/ });
  await screen.findByText('Connected to Sisyphus 1.2.3');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('follows another tab that signs in or out before this one is signed in', async () => {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(VERSION)));
  const answerNow = fetch;
  const askedWhoIsSignedIn = vi.fn();
  // The first answer about the session never arrives.
  vi.stubGlobal('fetch', (url: URL, init?: RequestInit) => {
    if (url.pathname !== '/auth/session') return answerNow(url, init);
    askedWhoIsSignedIn();
    vi.stubGlobal('fetch', answerNow);
    return new Promise(() => undefined);
  });
  openApp('/?from=here');
  await waitFor(() => {
    expect(askedWhoIsSignedIn).toHaveBeenCalled();
  });
  server.account = null;
  tellOtherTabs(null);
  await screen.findByRole('heading', { name: 'Sign in' });

  // Hearing again that nobody is signed in keeps what someone typed.
  const email = screen.getByLabelText('Email');
  tellOtherTabs(null);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.getByLabelText('Email')).toBe(email);

  server.account = GRACE;
  tellOtherTabs(GRACE.id);
  await screen.findByRole('button', { name: /Grace/ });
  expect(window.location.search).toBe('?from=here');
});

test('tells the other tabs who signed in or out', async () => {
  const heard = vi.fn();
  const stop = listenToOtherTabs(heard);
  server.account = null;
  openApp('/sign-in');
  await screen.findByRole('heading', { name: 'Sign in' });
  fetchMock.mockResolvedValueOnce(Response.json({ account: GRACE }));
  fetchMock.mockResolvedValueOnce(Response.json(VERSION));
  signInAsGrace();
  await signOut();
  await waitFor(() => {
    expect(heard.mock.calls).toEqual([[GRACE.id], [null]]);
  });
  stop();
});
