import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { mockFetch, openApp, VERSION } from '../../testing/open-app.tsx';

const post = mockFetch({ needed: true, publicUrl: 'https://public.example.com' });
const DETAILS = { Name: 'Ada', Email: 'ada@example.com', Password: 'push the boulder up' };

/** Fills in the form and sends it. */
async function send(changes: Partial<typeof DETAILS> = {}) {
  openApp();
  await screen.findByRole('heading', { name: 'Create the admin account' });
  for (const [label, value] of Object.entries({ ...DETAILS, ...changes })) {
    fireEvent.change(field(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

function noteOf(label: string) {
  return document.getElementById(field(label).getAttribute('aria-describedby') ?? '')?.textContent;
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

test('sends the details once, however often someone clicks, and opens the app', async () => {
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

  post.mockResolvedValue(Response.json(VERSION));
  answer(Response.json({ account: {} }));
  expect(await screen.findByText('Connected to Sisyphus 1.2.3')).toBeDefined();
  expect(window.location.pathname).toBe('/');
});

const refuse = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });
const KEPT = ' What you typed is still here.';

test.each([
  ['a lost connection', new TypeError('Failed to fetch'), `Can’t reach the server. Check that it’s running, then try again.${KEPT}`],
  ['a server error', refuse(500, 'INTERNAL_SERVER_ERROR', 'Oops'), `Something went wrong on the server. Its log has the details.${KEPT}`],
  ['an unknown origin', refuse(403, 'UNKNOWN_ORIGIN', 'Check PUBLIC_URL.'), `Check PUBLIC_URL.${KEPT}`],
  ['a finished setup', refuse(409, 'SETUP_ALREADY_DONE', 'Ask an admin.'), 'Ask an admin.'],
])('explains %s, and keeps what was typed', async (_, result, message) => {
  if (result instanceof Error) post.mockRejectedValueOnce(result);
  else post.mockResolvedValueOnce(result);
  await send();
  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(Object.keys(DETAILS).map((label) => field(label).value)).toEqual(Object.values(DETAILS));

  // It can be sent again.
  post.mockResolvedValue(Response.json(VERSION));
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await waitFor(() => {
    expect(window.location.pathname).toBe('/');
  });
});

test('opens the app after someone else finished the setup', async () => {
  post.mockResolvedValueOnce(refuse(409, 'SETUP_ALREADY_DONE', 'Ask an admin.'));
  await send();
  await screen.findByRole('alert');
  post.mockResolvedValue(Response.json(VERSION));
  window.history.pushState({}, '', '/');
  expect(await screen.findByText('Connected to Sisyphus 1.2.3')).toBeDefined();
});
