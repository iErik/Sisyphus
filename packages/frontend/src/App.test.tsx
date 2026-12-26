import { focusManager, onlineManager } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { sendForm } from './testing/forms.ts';
import { ADA, errorResponse, mockFetch, openApp, server, VERSION } from './testing/open-app.tsx';

const fetchMock = mockFetch();
afterEach(() => {
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
});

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
  fetchMock.mockResolvedValueOnce(errorResponse(401, 'NOT_SIGNED_IN', 'Sign in first.'));
  act(() => {
    // Coming back to the window refreshes the data.
    focusManager.setFocused(true);
  });
  await screen.findByText('Your session has ended. Sign in to continue.');

  fetchMock.mockResolvedValueOnce(Response.json({ account: { ...ADA, id: '2' } }));
  fetchMock.mockReturnValueOnce(new Promise(() => undefined));
  sendForm({ Email: 'grace@example.com', Password: 'push the boulder up' }, 'Sign in');
  expect(await screen.findByText('Connecting to the server…')).toBeDefined();
  expect(window.location.search).toBe('?from=here');
});
