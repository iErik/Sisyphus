import { fireEvent, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { openApp, mockFetch, VERSION } from '../../testing/open-app.tsx';

const fetchMock = mockFetch();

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

  fetchMock.mockResolvedValueOnce(Response.json(VERSION));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Connected to Sisyphus 1.2.3')).toBeDefined();
});

test('shows an error from the server', async () => {
  fetchMock.mockResolvedValue(Response.json({ errors: [{ message: 'Something went wrong' }] }));
  openApp();
  expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong');
});
