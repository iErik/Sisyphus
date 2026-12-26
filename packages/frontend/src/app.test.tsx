import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './app.tsx';

const ADDRESS = 'https://sisyphus.example.com';
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  // The router scrolls to the top on every page, which jsdom can't do.
  vi.stubGlobal('scrollTo', vi.fn());
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

function openApp(path = '/', serverAddress = ADDRESS) {
  window.history.replaceState(null, '', path);
  render(<App serverAddress={serverAddress} />);
}

const VERSION = { data: { server: { version: '1.2.3' } } };

test('shows that it is loading until the server answers', async () => {
  let answer!: (response: Response) => void;
  fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  openApp();
  expect(await screen.findByText('Connecting to the server…')).toBeDefined();

  answer(Response.json(VERSION));
  expect(await screen.findByText('Connected to Sisyphus 1.2.3')).toBeDefined();
  expect(screen.queryByText('Connecting to the server…')).toBeNull();
});

test('sends its queries to the address it was started with', async () => {
  fetchMock.mockResolvedValue(Response.json(VERSION));
  openApp('/', 'https://tracker.example.org:8443');
  await screen.findByText('Connected to Sisyphus 1.2.3');

  expect(fetchMock.mock.calls.map(([address]) => address)).toEqual([
    new URL('https://tracker.example.org:8443/graphql'),
  ]);
});

test('says when the server is unreachable, and can try again', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  openApp();
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');

  fetchMock.mockResolvedValueOnce(Response.json(VERSION));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Connected to Sisyphus 1.2.3')).toBeDefined();
});

test('shows an error from the server', async () => {
  fetchMock.mockResolvedValue(Response.json({ errors: [{ message: 'Something went wrong' }] }));
  openApp();
  expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong');
});

test('shows a "not found" page for an unknown address', async () => {
  openApp('/nowhere');
  expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeDefined();
  expect(screen.getByRole('link', { name: 'Sisyphus' }).getAttribute('href')).toBe('/');
});
