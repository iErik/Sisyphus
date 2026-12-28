import { act, fireEvent, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { field, noteOf, sendForm } from '../../testing/forms.ts';
import { ADA, errorResponse, mockFetch, openApp, server, VERSION } from '../../testing/open-app.tsx';

const post = mockFetch({ setup: { needed: false }, account: null });
const DETAILS = { Name: 'Ada', Email: 'ada@example.com', Password: 'push the boulder up' };

const answerOnce = (answer: object) => post.mockResolvedValueOnce(Response.json(answer));
const refuseOnce = (code: string) => post.mockResolvedValueOnce(errorResponse(410, code, 'No.'));
const findTitle = (name: string) => screen.findByRole('heading', { name });

/** Opens an invite link that works, and fills in and sends the form. */
async function acceptInvite() {
  answerOnce({ open: true });
  openApp('/invite#secret');
  await findTitle('Create your account');
  sendForm(DETAILS, 'Create account');
}

test('creates the account of the link and opens the app, without the token in the address', async () => {
  const opened = acceptInvite();
  answerOnce({ account: ADA });
  answerOnce(VERSION);
  await opened;
  await screen.findByText('Connected to Sisyphus 1.2.3');
  expect(post.mock.calls.slice(0, 2).map(([url, init]) => [(url as URL).pathname, init?.body])).toEqual([
    ['/auth/invite/check', '{"token":"secret"}'],
    [
      '/auth/invite/accept',
      '{"name":"Ada","email":"ada@example.com","password":"push the boulder up","token":"secret"}',
    ],
  ]);
  expect(window.location.pathname + window.location.hash).toBe('/');
});

const DEAD = [
  ['INVITE_EXPIRED', 'This invite has expired', undefined],
  ['INVITE_REVOKED', 'This invite was revoked', undefined],
  ['INVITE_USED', 'This invite was already used', 'Sign in'],
  ['INVITE_UNKNOWN', 'This link doesn’t work', undefined],
] as const;

test.each(DEAD)('explains %s, and offers what can help', async (code, title, button) => {
  refuseOnce(code);
  openApp('/invite#secret');
  const shown = await findTitle(title);
  expect(document.activeElement).toBe(shown);
  expect(screen.queryByRole('button')?.textContent).toBe(button);
});

test.each(DEAD)('explains %s to someone who is signed in too, and leads back', async (code, title) => {
  server.account = ADA;
  refuseOnce(code);
  openApp('/invite#secret');
  await findTitle(title);
  answerOnce(VERSION);
  fireEvent.click(screen.getByRole('button', { name: 'Go to Sisyphus' }));
  await screen.findByText('Connected to Sisyphus 1.2.3');
});

test('gives the new title the focus when another link doesn’t work either', async () => {
  refuseOnce('INVITE_EXPIRED');
  openApp('/invite#secret');
  (await findTitle('This invite has expired')).blur();
  refuseOnce('INVITE_UNKNOWN');
  window.location.hash = '#other';
  const shown = await findTitle('This link doesn’t work');
  expect(document.activeElement).toBe(shown);
});

test('tells someone who is signed in what the invite is for, and lets them sign out to use it', async () => {
  server.account = ADA;
  answerOnce({ open: true });
  openApp('/invite#secret');
  await findTitle('You’re already signed in');
  screen.getByText('This invite creates a new account. To use it, sign out first. The link will still work.');
  answerOnce({});
  answerOnce({ open: true });
  fireEvent.click(screen.getByRole('button', { name: 'Sign out and use the invite' }));
  server.account = null;
  await findTitle('Create your account');
});

test('leads from a used invite to sign-in', async () => {
  refuseOnce('INVITE_USED');
  openApp('/invite#secret');
  await findTitle('This invite was already used');
  screen.getByText(/^Each link creates one account\. If you used it, sign in\./);
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await findTitle('Sign in');
});

test('says next to the email that it has an account, and keeps what was typed', async () => {
  const opened = acceptInvite();
  refuseOnce('EMAIL_IN_USE');
  await opened;
  await screen.findByText('This email has an account. Sign in, or use another one.');
  expect(noteOf('Email')).toBe('This email has an account. Sign in, or use another one.');
  expect(document.activeElement).toBe(field('Email'));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(Object.keys(DETAILS).map((label) => field(label).value)).toEqual(Object.values(DETAILS));
});

test('explains why the invite stopped working while someone filled in the form', async () => {
  const opened = acceptInvite();
  refuseOnce('INVITE_REVOKED');
  refuseOnce('INVITE_REVOKED');
  await opened;
  const shown = await findTitle('This invite was revoked');
  expect(document.activeElement).toBe(shown);
});

test('says that it checks the invite only when that takes a while', async () => {
  let answer!: (response: Response) => void;
  post.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  openApp('/invite#secret');
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(screen.queryByRole('heading')).toBeNull();
  await findTitle('Checking your invite…');
  answer(Response.json({ open: true }));
  await findTitle('Create your account');
});

test('leads to setup on a server without accounts', async () => {
  server.setup = { needed: true, publicUrl: 'https://public.example.com' };
  openApp('/invite#secret');
  await findTitle('Create the admin account');
  expect(window.location.hash).toBe('');
});
