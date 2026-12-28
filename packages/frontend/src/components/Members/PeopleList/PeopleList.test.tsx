import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ADA, mockFetch, openApp, readQuery, server } from '../../../testing/open-app.tsx';

// Not an admin, so that the page asks only for the people.
const fetchMock = mockFetch({ setup: { needed: false }, account: { ...ADA, role: 'member' } });

const PEOPLE = {
  data: {
    accounts: [
      { name: 'Ada', email: 'ada@example.com', role: 'ADMIN' },
      { name: 'Ada', email: 'other@example.com', role: 'MEMBER' },
    ],
  },
};
const linkFor = (email: string, minutes: number) =>
  ({ id: email, email, expiresAt: new Date(Date.now() + minutes * 60_000).toISOString() });

/** Answers an admin, who also sees the reset links. */
function answerAdmin(resetLinks: () => object) {
  server.account = ADA;
  const answers: Record<string, () => object> = { Accounts: () => PEOPLE, ResetLinks: resetLinks };
  fetchMock.mockImplementation((_, init) =>
    Promise.resolve(Response.json(answers[readQuery(init).name]?.() ?? { data: { invites: [] } })));
}

afterEach(() => { vi.useRealTimers(); });

const rows = () => screen.getAllByRole('listitem').map(({ textContent }) => textContent);

test('shows everyone, and marks who you are, also next to someone with the same name', async () => {
  fetchMock.mockResolvedValue(Response.json(PEOPLE));
  openApp('/members');
  await screen.findByText('Loading people…');
  await screen.findByText('other@example.com');
  expect(rows()).toEqual(['AAda (you)ada@example.comAdmin', 'AAdaother@example.comMember']);
  expect(screen.queryByText('Loading people…')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Actions/ })).toBeNull();
  expect(fetchMock).toHaveBeenCalledOnce();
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

test('shows admins who has a reset link, only for as long as it works', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const links = [linkFor('other@example.com', 61), linkFor('ada@example.com', -1)];
  const resetLinks = vi.fn(() => ({ data: { resetLinks: links } }));
  answerAdmin(resetLinks);
  openApp('/members');
  await screen.findByText('Reset link expires in 1 hour');
  expect(rows()).toEqual([
    'AAda (you)ada@example.comAdmin',
    'AAdaother@example.comReset link expires in 1 hourMember',
  ]);
  const pass = (minutes: number) => {
    act(() => void vi.advanceTimersByTime(minutes * 60_000));
  };
  pass(2);
  screen.getByText('Reset link expires in less than an hour');
  pass(60);
  expect(screen.queryByText(/^Reset link/)).toBeNull();
  expect(resetLinks).toHaveBeenCalledOnce();
});

test('offers nothing to admins while it doesn’t know who has a reset link, and says why', async () => {
  const resetLinks = vi.fn(() => ({ data: { resetLinks: [] as object[] } }));
  resetLinks.mockReturnValueOnce({ errors: [{ message: 'Something went wrong.' }] } as never);
  answerAdmin(resetLinks);
  openApp('/members');
  expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong.');
  expect(screen.queryByRole('button', { name: /^Actions/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('button', { name: 'Actions for Ada, other@example.com' });
  screen.getByRole('button', { name: 'Actions for Ada, ada@example.com' });
  expect(screen.queryByRole('alert')).toBeNull();
});
