import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { pressEscape } from '../../../testing/dialogs.ts';
import { ADA, mockFetch, openApp, server } from '../../../testing/open-app.tsx';

const fetchMock = mockFetch();

const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
const ANA = { id: '1', note: 'Ana, design', role: 'MEMBER', expiresAt: inDays(5) };
const NO_NOTE = { id: '2', note: null, role: 'ADMIN', expiresAt: inDays(1) };
const REVOKED = { data: { revokeInvite: { id: ANA.id } } };
const refusal = (code: string, message: string) => ({ errors: [{ message, extensions: { code } }] });

type Answer = object | Promise<Response>;

const NEVER = new Promise<Response>(() => undefined);
const send = (answer: Answer) =>
  answer instanceof Promise ? answer : Promise.resolve(Response.json(answer));

/** Answers the questions of the page. `invites` are the answers to its first, second… time asking. */
function answer({ invites, revoke = REVOKED }: { invites: [Answer, ...Answer[]]; revoke?: Answer }) {
  const asked: string[] = [];
  const answers = [...invites];
  fetchMock.mockImplementation((_, init) => {
    const name = /(query|mutation) (\w+)/.exec(init?.body as string)?.[2] ?? '';
    asked.push(name);
    if (name === 'Accounts') return Promise.resolve(Response.json({ data: { accounts: [] } }));
    if (name !== 'Invites') return send(revoke);
    return send((answers.length > 1 ? answers.shift() : answers[0]) ?? {});
  });
  return { timesAsked: (name: string) => asked.filter((other) => other === name).length };
}
const list = (...invites: object[]) => ({ data: { invites } });

async function openWindow() {
  openApp('/members');
  fireEvent.click(await screen.findByRole('button', { name: /^Revoke Ana, design/ }));
  return screen.getByRole<HTMLDialogElement>('dialog', { name: 'Revoke this invite?' });
}
const confirm = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Revoke invite' }));
};

test('tells invites apart, also those without a note', async () => {
  answer({ invites: [list(ANA, NO_NOTE)] });
  openApp('/members');
  await screen.findByText('Ana, design');
  expect(screen.getAllByRole('button', { name: /^Revoke/ }).map((button) => button.closest('li')?.textContent)).toEqual([
    'Ana, designExpires in 5 daysMemberRevoke',
    'No noteExpires tomorrowAdminRevoke',
  ]);
  screen.getByRole('button', { name: 'Revoke Ana, design Expires in 5 days Member' });
  fireEvent.click(screen.getByRole('button', { name: 'Revoke No note Expires tomorrow Admin' }));
  expect(screen.getByRole('dialog').textContent).toContain('The admin link that expires tomorrow stops working');
});

test('says when there are no open invites', async () => {
  answer({ invites: [list()] });
  openApp('/members');
  await screen.findByText(/^No open invites/);
});

test('says why the invites are missing, without claiming that there are none', async () => {
  answer({ invites: [refusal('NOT_ALLOWED', 'Only admins can do this.'), list(ANA)] });
  openApp('/members');
  expect((await screen.findByRole('alert')).textContent).toContain('Only admins can do this.');
  expect(screen.queryByText(/^No open invites/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Ana, design');
});

test("doesn't show members any invites, or ask for them", async () => {
  server.account = { ...ADA, role: 'member' };
  const { timesAsked } = answer({ invites: [list(ANA)] });
  openApp('/members');
  await waitFor(() => {
    expect(timesAsked('Accounts')).toBe(1);
  });
  expect(timesAsked('Invites')).toBe(0);
  expect(screen.queryByText(/invites/)).toBeNull();
});

test('revokes nothing until someone confirms', async () => {
  const { timesAsked } = answer({ invites: [list(ANA)] });
  const dialog = await openWindow();
  expect(dialog.textContent).toContain('The link for “Ana, design” stops working right away.');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(timesAsked('RevokeInvite')).toBe(0);
});

test('revokes once and stays open until the server answers', async () => {
  let finish!: (response: Response) => void;
  const revoke = new Promise<Response>((resolve) => (finish = resolve));
  const { timesAsked } = answer({ invites: [list(ANA, NO_NOTE), list(NO_NOTE)], revoke });
  const dialog = await openWindow();
  confirm();
  confirm();
  const busy = await screen.findByRole('button', { name: 'Revoking…' });
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  expect([busy, cancel].map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
  fireEvent.click(busy);
  fireEvent.click(cancel);
  pressEscape(dialog);
  expect(screen.getByRole('dialog')).toBe(dialog);
  expect(timesAsked('RevokeInvite')).toBe(1);

  finish(Response.json(REVOKED));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  // Its row is gone, so the focus can't go back there.
  expect(document.activeElement?.textContent).toBe('Open invites');
  await waitFor(() => {
    expect(screen.queryByText('Ana, design')).toBeNull();
  });
  screen.getByText('No note');
});

test('counts an invite that was revoked already as done', async () => {
  answer({ invites: [list(ANA), list()], revoke: refusal('INVITE_REVOKED', 'This invite has been revoked.') });
  await openWindow();
  confirm();
  await screen.findByText(/^No open invites/);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test.each(['INVITE_USED', 'INVITE_EXPIRED'])('never gives the focus to a row that is about to go: %s', async (code) => {
  // The list is still being refreshed when someone closes the window.
  answer({ invites: [list(ANA), NEVER], revoke: refusal(code, 'Too late.') });
  await openWindow();
  confirm();
  await screen.findByText('Too late.');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.activeElement?.textContent).toBe('Open invites');
  expect(screen.queryByText('Ana, design')).toBeNull();
});

test('says why an invite can’t be revoked, and refreshes the list', async () => {
  answer({ invites: [list(ANA), list()], revoke: refusal('INVITE_USED', 'This invite has already been used.') });
  await openWindow();
  confirm();
  expect((await screen.findByRole('alert')).textContent).toBe('This invite has already been used.');
  await screen.findByText(/^No open invites/);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(document.activeElement?.textContent).toBe('Open invites');
});
