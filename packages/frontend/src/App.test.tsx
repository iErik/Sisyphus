import { screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { openApp, mockFetch, VERSION } from './testing/open-app.tsx';

const fetchMock = mockFetch();

test('sends its queries to the address it was started with', async () => {
  fetchMock.mockResolvedValue(Response.json(VERSION));
  openApp('/', 'https://tracker.example.org:8443');
  await screen.findByText('Connected to Sisyphus 1.2.3');

  expect(fetchMock.mock.calls.map(([address]) => address)).toEqual([
    new URL('https://tracker.example.org:8443/graphql'),
  ]);
});
