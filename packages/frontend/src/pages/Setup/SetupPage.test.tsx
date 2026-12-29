import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import { field, noteOf, sendForm } from '../../testing/forms.ts';
import { ADA, errorResponse, mockFetch, openApp } from '../../testing/open-app.tsx';

const post = mockFetch({
  setup: { needed: true, publicUrl: 'https://public.example.com' },
  account: null,
});
beforeEach(() => {
  // What the start page asks for afterwards.
  post.mockImplementation(() => Promise.resolve(Response.json({ data: { projects: [] } })));
});
const DETAILS = { Name: 'Ada', Email: 'ada@example.com', Password: 'push the boulder up' };

/** Fills in the form and sends it. */
async function send(changes: Partial<typeof DETAILS> = {}) {
  openApp();
  await screen.findByRole('heading', { name: 'Create the admin account' });
  sendForm({ ...DETAILS, ...changes }, 'Create account');
}

test('shows the public address, and tells password managers what the fields are for', async () => {
  openApp();
  const address = await screen.findByLabelText<HTMLInputElement>('Public address');
  expect(address).toMatchObject({ value: 'https://public.example.com', readOnly: true });
  expect(noteOf('Password')).toBe('At least 12 characters');
  const purposes = Object.keys(DETAILS).map((label) => field(label).autocomplete);
  expect(purposes).toEqual(['name', 'username', 'new-password']);
});

test.each([
  ['Name', ' ', 'Enter your name'],
  ['Name', 'a'.repeat(101), 'Use up to 100 characters, on one line'],
  ['Email', 'ravi@example', 'Enter a full email address, like name@example.com'],
  ['Email', `${'a'.repeat(60)}@${'b.'.repeat(100)}example.com`, 'Use up to 254 characters'],
  ['Password', 'boulder', 'At least 12 characters. This one has 7.'],
  ['Password', '🪨'.repeat(11), 'At least 12 characters. This one has 11.'],
  ['Password', 'a'.repeat(129), 'At most 128 characters. This one has 129.'],
])('explains next to %s what is wrong with %j, and sends nothing', async (label, value, message) => {
  await send({ [label]: value });
  expect(noteOf(label)).toBe(message);
  expect(field(label).getAttribute('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(field(label));
  expect(document.querySelectorAll('[aria-invalid=true]')).toHaveLength(1);
  expect(post).not.toHaveBeenCalled();
});

test('goes to the first of several wrong fields, and keeps what was typed', async () => {
  await send({ Email: 'ada', Password: 'short' });
  expect(document.activeElement).toBe(field('Email'));
  expect(noteOf('Password')).toContain('This one has 5.');
  expect(field('Name').value).toBe('Ada');
});

test('sends the details once, however often someone clicks, then opens the start page', async () => {
  let answer!: (response: Response) => void;
  post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  await send();
  fireEvent.click(screen.getByRole('button', { name: /account/ }));
  const button = await screen.findByRole('button', { name: 'Creating account…' });
  fireEvent.click(button);
  expect(post).toHaveBeenCalledOnce();
  expect(post.mock.calls[0]?.[1]?.body).toBe(
    '{"name":"Ada","email":"ada@example.com","password":"push the boulder up"}',
  );

  answer(Response.json({ account: ADA }));
  await screen.findByRole('heading', { name: 'Sisyphus is ready' });
  expect(window.location.pathname).toBe('/');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Create your first project' }));
});

const KEPT = ' What you typed is still here.';

test.each([
  ['a lost connection', new TypeError('Failed to fetch'), `Can’t reach the server. Check that it’s running, then try again.${KEPT}`],
  ['a server error', errorResponse(500, 'INTERNAL_SERVER_ERROR', 'Oops'), `Something went wrong on the server. Its log has the details.${KEPT}`],
  ['an unknown origin', errorResponse(403, 'UNKNOWN_ORIGIN', 'Check PUBLIC_URL.'), `Check PUBLIC_URL.${KEPT}`],
  ['a finished setup', errorResponse(409, 'SETUP_ALREADY_DONE', 'Ask an admin.'), 'Ask an admin.'],
])('explains %s, and keeps what was typed', async (_, result, message) => {
  if (result instanceof Error) post.mockRejectedValueOnce(result);
  else post.mockResolvedValueOnce(result);
  await send();
  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(Object.keys(DETAILS).map((label) => field(label).value)).toEqual(Object.values(DETAILS));

  // It can be sent again.
  post.mockResolvedValueOnce(Response.json({ account: ADA }));
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await screen.findByRole('heading', { name: 'Sisyphus is ready' });
});

test('offers to sign in after someone else finished the setup', async () => {
  post.mockResolvedValueOnce(errorResponse(409, 'SETUP_ALREADY_DONE', 'Ask an admin.'));
  await send();
  expect(await screen.findByRole('alert')).toBeDefined();
  fireEvent.click(screen.getByRole('link', { name: 'Go to sign-in' }));
  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeDefined();
});
