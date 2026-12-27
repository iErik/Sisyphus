import { fireEvent, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { ADA, mockFetch, openApp, server } from '../../../testing/open-app.tsx';

// Not an admin, so that the page asks for nothing else.
const fetchMock = mockFetch({ setup: { needed: false }, account: { ...ADA, role: 'member' } });

const PEOPLE = {
  data: {
    accounts: [
      { name: 'Ada', email: 'ada@example.com', role: 'ADMIN' },
      { name: 'Ada', email: 'other@example.com', role: 'MEMBER' },
    ],
  },
};
const rows = () => screen.getAllByRole('listitem').map(({ textContent }) => textContent);

test('shows everyone, and marks who you are, also next to someone with the same name', async () => {
  fetchMock.mockResolvedValue(Response.json(PEOPLE));
  openApp('/members');
  await screen.findByText('Loading people…');
  await screen.findByText('other@example.com');
  expect(rows()).toEqual(['AAda (you)ada@example.comAdmin', 'AAdaother@example.comMember']);
  expect(screen.queryByText('Loading people…')).toBeNull();
});

test('marks someone else when they are the one signed in', async () => {
  server.account = { ...ADA, email: 'other@example.com' };
  fetchMock.mockResolvedValue(Response.json(PEOPLE));
  openApp('/members');
  await screen.findByText('other@example.com');
  expect(rows()).toEqual(['AAdaada@example.comAdmin', 'AAda (you)other@example.comMember']);
});

test('says why the list is missing, and can try again', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  openApp('/members');
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  expect(screen.queryByRole('listitem')).toBeNull();
  fetchMock.mockResolvedValueOnce(Response.json(PEOPLE));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('other@example.com');
});
