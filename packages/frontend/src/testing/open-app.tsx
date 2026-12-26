import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from '../App.tsx';
import type { Setup } from '../utils/setup.ts';

export const VERSION = { data: { server: { version: '1.2.3' } } };

/**
 * Replaces the network in every test of the file that calls this. Asking whether the server needs
 * setup always gets the same answer, so that each test only answers the requests it's about.
 */
export function mockFetch(setup: Setup = { needed: false }) {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubGlobal('fetch', (url: URL, init?: RequestInit) =>
      url.pathname === '/auth/setup' && init?.method !== 'POST'
        ? Promise.resolve(Response.json(setup))
        : fetchMock(url, init),
    );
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

/** What the server answers when it refuses a request, or fails. */
export const errorResponse = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

export function openApp(path = '/', serverAddress = 'https://sisyphus.example.com') {
  window.history.replaceState(null, '', path);
  render(<App serverAddress={serverAddress} />);
}
