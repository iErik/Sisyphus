import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { openApp, mockFetch, VERSION } from '../../testing/open-app.tsx';

const fetchMock = mockFetch();
afterEach(() => {
  focusManager.setFocused(undefined);
});

test('shows that it is loading until the server answers', async () => {
  let answer!: (response: Response) => void;
  fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  openApp();
  expect(await screen.findByText('Connecting to the server…')).toBeDefined();

  answer(Response.json(VERSION));
  expect(await screen.findByText('Connected to Sisyphus 1.2.3')).toBeDefined();
  expect(screen.queryByText('Connecting to the server…')).toBeNull();
});

test('says when the server is unreachable, and can try again', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  openApp();
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  const status = screen.getByRole('status');

  fetchMock.mockResolvedValueOnce(Response.json(VERSION));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  // The same element, so that a screen reader announces the change.
  expect(await screen.findByText('Connected to Sisyphus 1.2.3')).toBe(status);
});

test('shows an error from the server', async () => {
  fetchMock.mockResolvedValue(Response.json({ errors: [{ message: 'Something went wrong' }] }));
  openApp();
  expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong');
});

test('keeps showing the version when a later refresh fails', async () => {
  fetchMock.mockResolvedValueOnce(Response.json(VERSION));
  openApp();
  await screen.findByText('Connected to Sisyphus 1.2.3');

  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await act(async () => {
    // Coming back to the window refreshes the data.
    focusManager.setFocused(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Connected to Sisyphus 1.2.3')).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
});
