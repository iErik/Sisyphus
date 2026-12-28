import { MutationCache } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pressEscape } from '../../../testing/dialogs.ts';
import { field, noteOf, sendForm } from '../../../testing/forms.ts';
import { ADA, errorResponse, mockFetch, openApp, readQuery, server } from '../../../testing/open-app.tsx';

const fetchMock = mockFetch();
const CURRENT = 'Current password';
const OLD = 'push the boulder up';
const NEW = 'roll it down again';
const EMAIL = {
  button: 'Change email',
  title: 'Change your email',
  busy: 'Changing email…',
  details: { 'New email': 'king@example.com', [CURRENT]: OLD },
};
const PASSWORD = {
  button: 'Change password',
  title: 'Change your password',
  busy: 'Changing password…',
  details: { 'New password': NEW, [CURRENT]: OLD },
};
const WINDOWS = { email: EMAIL, password: PASSWORD };
const NAMES = ['email', 'password'] as const;
const changed = (email = ADA.email) => {
  const account = { name: 'Ada', email };
  return Response.json({ data: { changeMyEmail: account, changeMyPassword: account } });
};
const sent = () => fetchMock.mock.calls.map(([, init]) => readQuery(init).variables);

// jsdom doesn't have this.
const scrollIntoView = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
  vi.restoreAllMocks();
  scrollIntoView.mockReset();
});

async function openWindow({ button, title }: typeof EMAIL | typeof PASSWORD) {
  if (!screen.queryByRole('heading', { name: 'Settings' })) openApp('/settings');
  fireEvent.click(await screen.findByRole('button', { name: button }));
  return screen.findByRole<HTMLDialogElement>('dialog', { name: title });
}

/** Types a value into each field of the open window, by its label, and sends it. */
function submit(details: Record<string, string>) {
  for (const [label, value] of Object.entries(details)) {
    fireEvent.change(field(label), { target: { value } });
  }
  // The page behind the window has a button with the same name.
  const button = screen.getByRole('dialog').querySelector('[type=submit]');
  if (button) fireEvent.click(button);
}

async function waitUntilClosed() {
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
}

test('changes the email, and shows it on the page and in the avatar menu', async () => {
  await openWindow(EMAIL);
  fetchMock.mockResolvedValueOnce(changed('king@example.com'));
  submit(EMAIL.details);
  await waitUntilClosed();
  expect(sent()).toEqual([{ email: 'king@example.com', currentPassword: OLD }]);
  expect(screen.getByRole('alert').textContent).toBe(
    'Your email was changed. Use the new one the next time you sign in.',
  );
  screen.getByText('king@example.com');
  expect(scrollIntoView).toHaveBeenCalledOnce();
});

test('changes the password, and says that other devices were signed out until the next change', async () => {
  await openWindow(PASSWORD);
  fetchMock.mockResolvedValueOnce(changed());
  submit(PASSWORD.details);
  await waitUntilClosed();
  expect(sent()).toEqual([{ newPassword: NEW, currentPassword: OLD }]);
  expect(screen.getByRole('alert').textContent).toBe(
    'Your password was changed, and your other devices were signed out.',
  );
  await openWindow(EMAIL);
  expect(screen.queryByRole('alert')).toBeNull();
});

test.each<[keyof typeof WINDOWS, string, string, string]>([
  ['email', 'New email', 'ada@example', 'Enter a full email address, like name@example.com'],
  ['email', 'New email', 'ADA@example.com', 'This is already your email.'],
  ['email', CURRENT, '', 'Enter your current password'],
  ['password', CURRENT, '', 'Enter your current password'],
  ['password', 'New password', 'boulder', 'At least 12 characters. This one has 7.'],
])('%s: explains next to %s what is wrong with %j, and sends nothing', async (name, label, value, message) => {
  await openWindow(WINDOWS[name]);
  submit({ ...WINDOWS[name].details, [label]: value });
  expect(noteOf(label)).toBe(message);
  expect(document.activeElement).toBe(field(label));
  expect(document.querySelectorAll('[aria-invalid=true]')).toHaveLength(1);
  expect(fetchMock).not.toHaveBeenCalled();
});

const WRONG = 'This isn’t your current password.';
test.each<[keyof typeof WINDOWS, string, string, string]>([
  ['email', 'WRONG_PASSWORD', CURRENT, WRONG],
  ['email', 'EMAIL_IN_USE', 'New email', 'Another account uses this email.'],
  ['password', 'WRONG_PASSWORD', CURRENT, WRONG],
])('%s: shows the answer %s next to %s', async (name, code, label, message) => {
  await openWindow(WINDOWS[name]);
  fetchMock.mockResolvedValueOnce(errorResponse(400, code, 'From the server.'));
  submit(WINDOWS[name].details);
  await waitFor(() => {
    expect(noteOf(label)).toBe(message);
  });
  expect(document.activeElement).toBe(field(label));
  expect(screen.queryByRole('alert')).toBeNull();
});

test.each(NAMES)('%s: shows other failures above the buttons, and keeps the window', async (name) => {
  await openWindow(WINDOWS[name]);
  fetchMock.mockResolvedValueOnce(errorResponse(400, 'TOO_MANY_ATTEMPTS', 'Wait.'));
  submit(WINDOWS[name].details);
  expect((await screen.findByRole('alert')).textContent).toBe('Wait.');
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  submit({});
  await waitFor(() => {
    expect(screen.getByRole('alert').textContent).toContain('Can’t reach the server');
  });
  expect(field(CURRENT).value).toBe(OLD);
});

test.each(NAMES)('%s: sends once and stays open until the server answers', async (name) => {
  const dialog = await openWindow(WINDOWS[name]);
  const answer = Promise.withResolvers<Response>();
  fetchMock.mockReturnValueOnce(answer.promise);
  submit(WINDOWS[name].details);
  // Before the page shows that it's sending.
  submit({});
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('button', { name: WINDOWS[name].busy });
  submit({});
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  pressEscape(dialog);
  expect(dialog.isConnected && dialog.open).toBe(true);
  expect(fetchMock).toHaveBeenCalledOnce();
  answer.resolve(changed());
  await waitUntilClosed();
});

test.each(NAMES)('%s: forgets the passwords when the window closes', async (name) => {
  // The app doesn't show its cache, but every request it sends goes through here.
  const build = vi.spyOn(MutationCache.prototype, 'build');
  const requests = () => (build.mock.contexts[0] as MutationCache | undefined)?.getAll();
  for (const close of ['Cancel', 'Escape', 'change']) {
    const dialog = await openWindow(WINDOWS[name]);
    expect(Object.keys(WINDOWS[name].details).map((label) => field(label).value)).toEqual(['', '']);
    fetchMock.mockResolvedValueOnce(errorResponse(400, 'WRONG_PASSWORD', 'Wrong.'));
    submit(WINDOWS[name].details);
    await screen.findByText(WRONG);
    // Otherwise this would find nothing, wherever they are.
    expect(JSON.stringify(requests()?.map(({ state }) => state))).toContain(OLD);
    if (close === 'Cancel') fireEvent.click(screen.getByRole('button', { name: close }));
    if (close === 'Escape') pressEscape(dialog);
    if (close === 'change') {
      fetchMock.mockResolvedValueOnce(changed());
      submit({});
    }
    await waitUntilClosed();
    await waitFor(() => {
      expect(requests()).toEqual([]);
    });
  }
});

test.each(NAMES)('%s: tells password managers what each field is for, and never sends whose it is', async (name) => {
  const dialog = await openWindow(WINDOWS[name]);
  const username = dialog.querySelector<HTMLInputElement>('[autocomplete=username]');
  expect(username).toMatchObject({ value: ADA.email, hidden: true, name: '' });
  expect(field(CURRENT).autocomplete).toBe('current-password');
  expect(Object.keys(WINDOWS[name].details).map((label) => field(label).autocomplete)[0]).toBe(
    name === 'email' ? 'email' : 'new-password',
  );
});

test("doesn't wait for a name that is still being saved", async () => {
  openApp('/settings');
  await screen.findByRole('heading', { name: 'Settings' });
  fetchMock.mockReturnValueOnce(new Promise(() => undefined));
  sendForm({ Name: 'Ada King' }, 'Save changes');
  await screen.findByText('Saving…');
  await openWindow(PASSWORD);
  fetchMock.mockResolvedValueOnce(changed());
  submit(PASSWORD.details);
  await waitUntilClosed();
});

test.each(NAMES)('%s: goes to sign-in when the session ended while the window was open', async (name) => {
  await openWindow(WINDOWS[name]);
  server.account = null;
  fetchMock.mockResolvedValueOnce(errorResponse(401, 'NOT_SIGNED_IN', 'Sign in to do this.'));
  submit(WINDOWS[name].details);
  await screen.findByText('Your session has ended. Sign in to continue.');
  expect(screen.queryByRole('dialog')).toBeNull();
});
