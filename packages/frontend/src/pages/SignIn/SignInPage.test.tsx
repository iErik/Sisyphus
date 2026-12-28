import { fireEvent, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { field, noteOf, sendForm } from '../../testing/forms.ts';
import { ADA, errorResponse, mockFetch, openApp, server } from '../../testing/open-app.tsx';

const post = mockFetch({ setup: { needed: false }, account: null });
const CREDENTIALS = { Email: 'ada@example.com', Password: 'push the boulder up' };

async function send(changes: Partial<typeof CREDENTIALS> = {}, path = '/') {
  openApp(path);
  await screen.findByRole('heading', { name: 'Sign in' });
  sendForm({ ...CREDENTIALS, ...changes }, 'Sign in');
}

test.each([
  ['Email', 'ada@example', 'Enter a full email address, like name@example.com'],
  ['Password', '', 'Enter your password'],
])('explains next to %s what is wrong with %j, and sends nothing', async (label, value, message) => {
  await send({ [label]: value });
  expect(noteOf(label)).toBe(message);
  expect(document.activeElement).toBe(field(label));
  expect(post).not.toHaveBeenCalled();
});

test('signs in and opens the page that someone wanted', async () => {
  post.mockResolvedValueOnce(Response.json({ account: ADA }));
  await send({}, '/projects/SIS?view=board#secret');
  // The part after the "#" can be a secret, and this address is sent to the server.
  expect(window.location.href).toMatch(/\/sign-in\?return=%2Fprojects%2FSIS%3Fview%3Dboard$/);
  await screen.findByText('Page not found');
  expect(window.location.pathname + window.location.search).toBe('/projects/SIS?view=board');
  expect(post.mock.calls[0]?.[1]?.body).toBe(
    '{"email":"ada@example.com","password":"push the boulder up"}',
  );
});

test.each([
  ['', '/'],
  ['?return=%2Fprojects%3Fview%3Dboard', '/projects?view=board'],
  ['?return=%2F%2Fevil.example%2Fprojects', '/'],
  ['?return=%2Fsign-in', '/'],
])('sends someone who is signed in on from /sign-in%s to %s', async (search, address) => {
  server.account = ADA;
  openApp(`/sign-in${search}`);
  await screen.findByRole('link', { name: 'Sisyphus' });
  expect(window.location.href).toBe(window.location.origin + address);
});

test('tells password managers what each field is for', async () => {
  openApp('/sign-in');
  await screen.findByRole('heading', { name: 'Sign in' });
  expect(field('Email').autocomplete).toBe('username');
  expect(field('Password').autocomplete).toBe('current-password');
});

test.each([
  ['wrong details', 401, 'WRONG_CREDENTIALS', 'Both could be wrong.'],
  ['too many attempts', 429, 'TOO_MANY_ATTEMPTS', 'Wait.'],
])('explains %s without blaming a field, and keeps what was typed', async (_, status, code, message) => {
  post.mockResolvedValueOnce(errorResponse(status, code, message));
  await send();
  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(document.querySelectorAll('[aria-invalid=true]')).toHaveLength(0);
  expect(field('Email').value).toBe(CREDENTIALS.Email);
  expect(field('Password').value).toBe(CREDENTIALS.Password);
});

test('opens and closes a hint for a forgotten password', async () => {
  openApp('/sign-in');
  const button = await screen.findByRole('button', { name: 'Forgot your password?' });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(button);
  expect(screen.getByRole('alert').textContent).toBe(
    'Ask an admin for a reset link. If no admin can sign in, whoever runs the server can create one there.',
  );
  expect(button.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(button);
  expect(screen.queryByRole('alert')).toBeNull();
});

test("doesn't say that the password changed because of an address", async () => {
  openApp('/sign-in?isPasswordChanged=true#isPasswordChanged');
  await screen.findByRole('heading', { name: 'Sign in' });
  expect(screen.queryByRole('alert')).toBeNull();
});
