import { fireEvent, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { ADA, mockFetch, openApp, readQuery, VERSION } from '../../testing/open-app.tsx';

mockFetch();

test('says why the app can’t open, and can try again', async () => {
  let fail!: (error: Error) => void;
  const lost = new TypeError('Failed to fetch');
  const fetchMock = vi.fn<typeof fetch>().mockRejectedValueOnce(lost);
  vi.stubGlobal('fetch', (url: URL, init?: RequestInit) => {
    // The version on the card, which stays away without a word.
    const isVersion = init?.body && readQuery(init).name === 'ServerInfo';
    return isVersion ? Promise.reject(lost) : fetchMock(url, init);
  });
  openApp();
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  expect(screen.queryByRole('link')).toBeNull();

  fetchMock.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('button', { name: 'Trying again…' });
  // Gone in the meantime, so that a screen reader announces the same message again.
  expect(screen.queryByRole('alert')).toBeNull();
  fail(lost);
  await screen.findByRole('alert');

  fetchMock.mockResolvedValueOnce(Response.json({ account: ADA }));
  fetchMock.mockResolvedValueOnce(Response.json(VERSION));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Connected to Sisyphus 1.2.3')).toBeDefined();
});
