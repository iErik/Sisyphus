import { onlineManager } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { openApp, mockFetch, VERSION } from './testing/open-app.tsx';

const fetchMock = mockFetch();
afterEach(() => {
  onlineManager.setOnline(true);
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
