import { MutationCache } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { field, noteOf, sendForm } from '../../testing/forms.ts';
import { ADA, errorResponse, mockFetch, openApp, server, PROJECTS } from '../../testing/open-app.tsx';
import { listenToOtherTabs } from '../../utils/other-tabs.ts';

const post = mockFetch({ setup: { needed: false }, account: null });
const GRACE = { ...ADA, id: '2', name: 'Grace', email: 'grace@example.com' };
const PASSWORD = 'let it roll down again';

const answerOnce = (answer: object) => post.mockResolvedValueOnce(Response.json(answer));
const refuseOnce = (code: string) => post.mockResolvedValueOnce(errorResponse(410, code, 'No.'));
const findTitle = (name: string) => screen.findByRole('heading', { name });
const answerCheck = ({ email } = ADA) => answerOnce({ account: { email } });
const save = (password = PASSWORD) => {
  sendForm({ 'New password': password }, 'Save new password');
};
const CHANGED = 'Your password was changed. Sign in with the new one.';

/** Opens a link that works for Ada's account. */
async function openForm() {
  answerCheck();
  openApp('/reset#secret');
  await findTitle('Set a new password');
}

/** Listens as another tab would, until the end of the test. */
function listen(onTestFinished: (stop: () => void) => void) {
  const heard = vi.fn();
  onTestFinished(listenToOtherTabs(heard));
  return heard;
}

test('sets the password for the account of the link, and leads to sign-in', async () => {
  await openForm();
  expect(field('Account').value).toBe(ADA.email);
  expect(field('Account').readOnly).toBe(true);
  expect([field('Account').autocomplete, field('New password').autocomplete]).toEqual(['username', 'new-password']);
  answerOnce({ changed: true });
  save();
  await findTitle('Sign in');
  expect(screen.getByRole('alert').textContent).toBe(CHANGED);
  expect(window.location.pathname + window.location.hash).toBe('/sign-in');
  expect(post.mock.calls.map(([url, init]) => [(url as URL).pathname, init?.body])).toEqual([
    ['/auth/reset-link/check', '{"token":"secret"}'],
    ['/auth/reset-link/use', `{"token":"secret","password":"${PASSWORD}"}`],
  ]);
});

const DEAD = [
  ['EXPIRED', 'This link has expired', /^Reset links last 24 hours\./, undefined],
  ['REVOKED', 'This link was revoked', /^An admin turned it off or created a newer one\./, undefined],
  ['USED', 'This link was already used', /^Each link works once\. Sign in with the new password\./, 'Sign in'],
  ['UNKNOWN', 'This link doesn’t work', /^Part of it may be missing\./, undefined],
] as const;

test.each(DEAD)('explains a link that is %s, and offers what can help', async (reason, title, text, button) => {
  refuseOnce(`RESET_LINK_${reason}`);
  openApp('/reset#secret');
  const shown = await findTitle(title);
  expect(document.activeElement).toBe(shown);
  screen.getByText(text);
  expect(screen.queryByRole('button')?.textContent).toBe(button);
});

test('says next to the password what is wrong with it, and sends nothing', async () => {
  await openForm();
  save('short');
  expect(noteOf('New password')).toBe('At least 12 characters. This one has 5.');
  expect(document.activeElement).toBe(field('New password'));
  expect(post).toHaveBeenCalledOnce();
});

test('says when there were too many attempts, and keeps what was typed', async () => {
  await openForm();
  post.mockResolvedValueOnce(errorResponse(429, 'TOO_MANY_ATTEMPTS', 'Wait a minute.'));
  save();
  expect((await screen.findByRole('alert')).textContent).toBe('Wait a minute.');
  expect(field('New password').value).toBe(PASSWORD);
});

test('explains why the link stopped working while someone was typing', async () => {
  await openForm();
  refuseOnce('RESET_LINK_REVOKED');
  refuseOnce('RESET_LINK_REVOKED');
  save();
  const shown = await findTitle('This link was revoked');
  expect(document.activeElement).toBe(shown);
});

test('forgets the password once the form is gone', async () => {
  const build = vi.spyOn(MutationCache.prototype, 'build');
  await openForm();
  answerOnce({ changed: true });
  save();
  await findTitle('Sign in');
  const cache = build.mock.contexts[0] as MutationCache;
  await waitFor(() => {
    expect(cache.getAll()).toEqual([]);
  });
});

test('still says that the password changed when the connection breaks right after', async () => {
  await openForm();
  answerOnce({ changed: true });
  const network = window.fetch.bind(window);
  let isBroken = true;
  vi.stubGlobal('fetch', (url: URL, init?: RequestInit) =>
    isBroken && init?.method !== 'POST' ? Promise.reject(new TypeError('Failed to fetch')) : network(url, init),
  );
  save();
  await findTitle('Sisyphus can’t open');
  isBroken = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await findTitle('Sign in');
  expect(screen.getByRole('alert').textContent).toBe(CHANGED);
});

test('signs out the same account here and in the other tabs', async ({ onTestFinished }) => {
  const heard = listen(onTestFinished);
  server.account = ADA;
  await openForm();
  answerOnce({ changed: true });
  server.account = null;
  save();
  await findTitle('Sign in');
  await waitFor(() => {
    expect(heard.mock.calls).toEqual([[null]]);
  });
});

test('doesn’t tell the other tabs that nobody is signed in when someone else is', async ({ onTestFinished }) => {
  await openForm();
  const heard = listen(onTestFinished);
  answerOnce({ changed: true });
  // Someone signed in in another tab, and this one didn't hear about it.
  server.account = GRACE;
  answerOnce(PROJECTS);
  save();
  await screen.findByRole('button', { name: /Grace/ });
  await waitFor(() => {
    expect(heard.mock.calls).toEqual([[GRACE]]);
  });
});

test('notices that the session ended when only the answer to saving got lost', async () => {
  server.account = ADA;
  await openForm();
  post.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  save();
  await screen.findByText(/^Can’t reach the server/);
  server.account = null;
  refuseOnce('RESET_LINK_USED');
  refuseOnce('RESET_LINK_USED');
  save();
  await findTitle('This link was already used');
  screen.getByRole('button', { name: 'Sign in' });
});

test('asks someone with another account to sign out first', async () => {
  server.account = GRACE;
  answerCheck();
  openApp('/reset#secret');
  await findTitle('You’re already signed in');
  screen.getByText(`This link sets a new password for ${ADA.email}. To use it, sign out first. The link will still work.`);
  answerOnce({});
  answerCheck();
  server.account = null;
  fireEvent.click(screen.getByRole('button', { name: 'Sign out and use the link' }));
  await findTitle('Set a new password');
});

test('keeps another link that opens while the first one is being saved', async () => {
  await openForm();
  const saved = Promise.withResolvers<Response>();
  post.mockReturnValueOnce(saved.promise);
  save();
  answerCheck(GRACE);
  window.location.hash = '#other';
  await screen.findByDisplayValue(GRACE.email);
  expect(field('New password').value).toBe('');
  answerCheck(GRACE);
  saved.resolve(Response.json({ changed: true }));
  await waitFor(() => {
    expect(post).toHaveBeenCalledTimes(4);
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(window.location.hash).toBe('#other');
  answerOnce({ changed: true });
  save();
  await findTitle('Sign in');
  expect(post.mock.lastCall?.[1]?.body).toBe(`{"token":"other","password":"${PASSWORD}"}`);
});

test('sets the password of the account that it shows, also while another link is being checked', async () => {
  await openForm();
  post.mockReturnValueOnce(new Promise(() => undefined));
  window.location.hash = '#other';
  await waitFor(() => {
    expect(post).toHaveBeenCalledTimes(2);
  });
  answerOnce({ changed: true });
  save();
  // Then, the page checks the other link again.
  answerCheck(GRACE);
  await screen.findByDisplayValue(GRACE.email);
  expect(post.mock.calls[2]?.[1]?.body).toBe(`{"token":"secret","password":"${PASSWORD}"}`);
});

test('says that it checks the link only when that takes a while', async () => {
  const check = Promise.withResolvers<Response>();
  post.mockReturnValueOnce(check.promise);
  openApp('/reset#secret');
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(screen.queryByRole('heading')).toBeNull();
  await findTitle('Checking your link…');
  check.resolve(Response.json({ account: { email: ADA.email } }));
  await findTitle('Set a new password');
});

test('forgets what the last session saw, before someone else signs in', async () => {
  const people = (...accounts: object[]) => ({ data: { accounts, invites: [], resetLinks: [] } });
  const answers: Record<string, object> = { '/graphql': people({ ...ADA, name: 'Only for Ada', role: 'ADMIN' }) };
  post.mockImplementation((url) => {
    const { pathname } = url as URL;
    return Promise.resolve(Response.json(answers[pathname] ?? { account: pathname.includes('check') ? ADA : GRACE }));
  });
  server.account = ADA;
  openApp('/members');
  await screen.findByText('Only for Ada');
  act(() => { window.history.pushState(null, '', '/reset#secret'); });
  await findTitle('Set a new password');
  server.account = null;
  save();
  await findTitle('Sign in');
  answers['/graphql'] = PROJECTS;
  sendForm({ Email: GRACE.email, Password: PASSWORD }, 'Sign in');
  await screen.findByRole('button', { name: /Grace/ });

  post.mockReturnValue(new Promise(() => undefined));
  act(() => { window.history.pushState(null, '', '/members'); });
  await screen.findByText('Loading people…');
  expect(screen.queryByText('Only for Ada')).toBeNull();
});
