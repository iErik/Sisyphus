import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from '../App.tsx';

export const VERSION = { data: { server: { version: '1.2.3' } } };

/** Replaces the network in every test of the file that calls this. */
export function mockFetch() {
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
  return fetchMock;
}

export function openApp(path = '/', serverAddress = 'https://sisyphus.example.com') {
  window.history.replaceState(null, '', path);
  render(<App serverAddress={serverAddress} />);
}
