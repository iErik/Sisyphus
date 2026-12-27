import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import { invites } from '../invites/invites-tables.ts';
import { resetLinks } from '../reset-links/reset-links-tables.ts';
import { ADA, browserHeaders, captureLog, PASSWORD, useAccountsApp } from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { linkEmails } from './link-emails-tables.ts';
import { canEmailLinks, emailInvite, emailResetLink } from './link-emails.ts';
import type { Email, Mailer } from './mailer.ts';

const send = vi.fn<Mailer['send']>();
const mailer: Mailer = { send, check: vi.fn(), stop: vi.fn(), idle: vi.fn(), track: (work) => work() };
const { database, post, ask, changeWhileWaiting } = useAccountsApp(undefined, mailer);
const MINUTE = 60 * 1000;
const ANA = 'ana@example.com';
let headers: Record<string, string>;
let readLog: () => string;
let sent: Email[];

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
  readLog = captureLog();
  sent = [];
  send.mockReset().mockImplementation((email) => Promise.resolve(void sent.push(email)));
});

/** Runs a query, and gives the code of its error, or "ok" with its data. */
async function run(query: string, as = headers, variables = {}) {
  const answer = (await (await ask(query, as, variables)).json()) as {
    data?: Record<string, { link: string }>;
    errors?: { extensions: { code: string } }[];
  };
  return { code: answer.errors?.[0]?.extensions.code ?? 'ok', data: answer.data };
}
async function create(mutation: string): Promise<string> {
  const { data } = await run(`mutation { created: ${mutation} { link } }`);
  return data?.['created']?.link.split('#')[1] ?? '';
}
const createInvite = () => create('createInvite(role: MEMBER)');
const createReset = (email = ADA.email) => create(`createResetLink(email: "${email}")`);
const sendInvite = async (token: string, email = ANA, as = headers) => {
  const query = 'mutation ($token: String!, $email: String!) { emailInvite(token: $token, email: $email) { id } }';
  return (await run(query, as, { token, email })).code;
};
const sendReset = async (token: string, as = headers) =>
  (await run('mutation ($token: String!) { emailResetLink(token: $token) { id } }', as, { token })).code;
const count = (codes: string[], code: string) => codes.filter((one) => one === code).length;

test('emails an invite, and stores and logs neither its address nor its link', async () => {
  const token = await createInvite();
  expect(await sendInvite(token)).toBe('ok');
  const [row] = await database.select().from(linkEmails);
  const [admin] = await database.select().from(accounts);
  expect(row).toMatchObject({ sentBy: admin?.id, sentAt: expect.any(Date) as Date });
  expect(sent).toMatchObject([{ to: ANA }]);
  expect(sent[0]?.text).toContain(`\n${AUTH_SETTINGS.publicUrl}/invite#${token}\n`);
  expect(sent[0]?.text).toMatch(/^Ada invited you .* works once, until \d+ \w+ \d{4} at \d\d:\d\d UTC\./s);
  expect(readLog()).toBe(`Invite ${row?.inviteId ?? ''} was emailed by account ${row?.sentBy ?? ''}.`);
  const { rows } = await database.$client.query('select link_email, invite from link_email, invite');
  expect(JSON.stringify(rows)).not.toMatch(new RegExp(`${ANA}|${token}`));

  const bo = { token, name: 'Bo', email: 'bo@example.com', password: PASSWORD };
  const accept = () => post('/auth/invite/accept', bo);
  expect([(await accept()).status, (await accept()).status]).toEqual([200, 410]);
});

test("emails a reset link to its account's current address", async () => {
  const token = await createReset();
  await database.update(accounts).set({ email: 'new@example.com' });
  expect(await sendReset(token)).toBe('ok');
  expect(sent).toMatchObject([{ to: 'new@example.com' }]);
  expect(sent[0]?.text).toContain(`\n${AUTH_SETTINGS.publicUrl}/reset#${token}\n`);
  expect(sent[0]?.text).toMatch(/^Ada sent you .* works once, until .* UTC\. Your old password works until/s);
  expect(readLog()).toMatch(/^Reset link \S+ was emailed by account \S+\.$/m);
  expect(readLog()).not.toMatch(new RegExp(`${token}|new@example.com`));
});

test.each([
  ['made up', '', 'UNKNOWN'],
  ['expired', "expires_at = '2020-01-01'", 'EXPIRED'],
  ['revoked', 'revoked_at = now()', 'REVOKED'],
  ['used', 'used_at = now()', 'USED'],
])('sends nothing for a link that is %s', async (_, change, reason) => {
  const [invite, reset] = [await createInvite(), await createReset()];
  if (change) await database.$client.query(`update invite set ${change}; update reset_link set ${change}`);
  expect(await sendInvite(change ? invite : 'made-up')).toBe(`INVITE_${reason}`);
  expect(await sendReset(change ? reset : 'made-up')).toBe(`RESET_LINK_${reason}`);
  expect([sent, await database.$count(linkEmails)]).toEqual([[], 0]);
});

test.each([
  '',
  'ana',
  'a@example.com, b@example.com',
  'Ana <ana@example.com>',
  'ana@example.com\nBcc: b@example.com',
  'ä@example.com',
  `${'a'.repeat(250)}@example.com`,
])(
  'refuses the address %j before anything else happens',
  async (email) => {
    expect(await sendInvite(await createInvite(), email)).toBe('INVALID_INPUT');
    expect([send.mock.calls, await database.$count(linkEmails), readLog()]).toEqual([[], 0, '']);
  },
);

test.each([
  ['a member', 'member', 'NOT_ALLOWED'],
  ['someone who is signed out', undefined, 'NOT_SIGNED_IN'],
] as const)('refuses %s, also without GraphQL', async (_, role, code) => {
  const [invite, reset] = [await createInvite(), await createReset()];
  await database.update(accounts).set({ role: 'member' });
  const as = role ? headers : {};
  expect([await sendInvite(invite, ANA, as), await sendReset(reset, as)]).toEqual([code, code]);
  expect((await run('{ canEmailLinks }', as)).code).toBe(code);

  const sender = { database, publicUrl: AUTH_SETTINGS.publicUrl, mailer };
  const asker = role && { id: '1', name: 'Grace', email: 'grace@example.com', role };
  await expect(emailInvite(sender, asker, { token: invite, email: ANA })).rejects.toMatchObject({ code });
  await expect(emailResetLink(sender, asker, reset)).rejects.toMatchObject({ code });
  expect(() => canEmailLinks(mailer, asker)).toThrow(expect.objectContaining({ code }) as Error);
  expect(sent).toEqual([]);
});

describe('each link', () => {
  test('is emailed only once, whatever the address and however long ago', async () => {
    const [invite, reset] = [await createInvite(), await createReset()];
    expect([await sendInvite(invite), await sendReset(reset)]).toEqual(['ok', 'ok']);
    await database.$client.query("update link_email set started_at = started_at - interval '1 day'");
    expect(await sendInvite(invite, 'bo@example.com')).toBe('LINK_ALREADY_EMAILED');
    expect(await sendReset(reset)).toBe('LINK_ALREADY_EMAILED');
    expect(sent).toHaveLength(2);
  });

  test('is emailed once when 30 requests come at once, and nothing stays locked meanwhile', async () => {
    const token = await createInvite();
    const { promise, resolve } = Promise.withResolvers<undefined>();
    send.mockImplementation((email) => { sent.push(email); return promise; });
    const answered: string[] = [];
    const answers = Array.from({ length: 30 }, async (_, i) => {
      const code = await sendInvite(token, `a${i.toString()}@example.com`);
      answered.push(code);
      return code;
    });
    // Everyone else gets an answer before the mail server gives one.
    await vi.waitFor(() => { expect(answered).toHaveLength(29); });
    expect(database.$client.idleCount).toBe(database.$client.totalCount);
    resolve(undefined);
    const codes = await Promise.all(answers);
    expect([count(codes, 'ok'), count(codes, 'LINK_ALREADY_EMAILED'), sent.length]).toEqual([1, 29, 1]);
  });

  test('can be emailed again after a failure, whose reason is only in the log', async () => {
    const token = await createInvite();
    send.mockRejectedValueOnce(new Error('EAUTH: 535 no'));
    expect(await sendInvite(token)).toBe('EMAIL_FAILED');
    expect(readLog()).toMatch(/^Invite \S+ could not be emailed by account \S+: EAUTH: 535 no$/);
    expect(readLog()).not.toMatch(new RegExp(`${ANA}|${token}`));
    expect([await sendInvite(token), await sendInvite(token)]).toEqual(['ok', 'LINK_ALREADY_EMAILED']);
  });

  test('can be emailed again, once, a minute after a crash', async () => {
    const token = await createReset();
    const [link] = await database.select().from(resetLinks);
    const startedAt = (age: number) => ({ startedAt: new Date(Date.now() - age) });
    await database.insert(linkEmails).values({ id: 'old', resetLinkId: link?.id, ...startedAt(0.9 * MINUTE) });
    expect(await sendReset(token)).toBe('LINK_ALREADY_EMAILED');
    await database.update(linkEmails).set(startedAt(MINUTE));
    const codes = await Promise.all(Array.from({ length: 5 }, () => sendReset(token)));
    expect([count(codes, 'ok'), sent.length]).toEqual([1, 1]);
  });
});

describe('the limit of 20 emails an hour', () => {
  const addEmails = async (amount: number, age: number, change: Partial<typeof linkEmails.$inferInsert> = {}) => {
    const [admin] = await database.select().from(accounts);
    const startedAt = new Date(Date.now() - age);
    const ids = Array.from({ length: amount }, () => crypto.randomUUID());
    const dates = { createdAt: startedAt, expiresAt: startedAt };
    const invite = { role: 'member' as const, ...dates };
    await database.insert(invites).values(ids.map((id) => ({ id, tokenHash: id, ...invite })));
    const email = { sentBy: admin?.id, startedAt, sentAt: startedAt, ...change };
    await database.insert(linkEmails).values(ids.map((id) => ({ id, inviteId: id, ...email })));
  };

  test("refuses the 21st, and counts no older, failed, abandoned or other admin's emails", async () => {
    await addEmails(19, 59 * MINUTE);
    await addEmails(20, 60 * MINUTE);
    await addEmails(20, MINUTE, { sentAt: null });
    await addEmails(20, MINUTE, { sentBy: null });
    const [invite, reset] = [await createInvite(), await createReset()];
    send.mockRejectedValueOnce(new Error('no'));
    expect([await sendInvite(invite), await sendInvite(invite)]).toEqual(['EMAIL_FAILED', 'ok']);
    expect(await sendReset(reset)).toBe('TOO_MANY_EMAILS');
    await database.$client.query("update link_email set started_at = started_at - interval '2 minutes'");
    expect(await sendReset(reset)).toBe('ok');
  });

  test('holds when 30 links are emailed at once', async () => {
    await addEmails(15, MINUTE);
    const tokens = await Promise.all(Array.from({ length: 30 }, createInvite));
    const codes = await Promise.all(tokens.map((token) => sendInvite(token)));
    expect([count(codes, 'ok'), count(codes, 'TOO_MANY_EMAILS'), sent.length]).toEqual([5, 25, 5]);
  });
});

test.each([
  ['invite', 'used', 'INVITE_USED'],
  ['invite', 'revoked', 'INVITE_REVOKED'],
  ['reset_link', 'used', 'RESET_LINK_USED'],
  ['reset_link', 'revoked', 'RESET_LINK_REVOKED'],
])('sends nothing for an %s that is being %s at that moment', async (table, change, code) => {
  const token = await (table === 'invite' ? createInvite() : createReset());
  // The way the server does it: it locks the link first, and saves the change later.
  const outcome = await changeWhileWaiting(
    `select from ${table} for update`,
    () => (table === 'invite' ? sendInvite(token) : sendReset(token)),
    `update ${table} set ${change}_at = now()`,
  );
  expect([outcome, sent, await database.$count(linkEmails)]).toEqual([code, [], 0]);
});

describe('while someone changes how they sign in', () => {
  test('sends nothing if the change is saved first', async () => {
    const token = await createReset();
    const change = "update account set email = 'new@example.com'; update reset_link set revoked_at = now()";
    expect(await changeWhileWaiting(change, () => sendReset(token))).toBe('RESET_LINK_REVOKED');
    expect(sent).toEqual([]);
  });

  test.each([
    [
      'their email',
      (i: number) =>
        `changeMyEmail(email: "ada${i.toString()}@example.com", currentPassword: "${PASSWORD}")`,
    ],
    ['their password', () => `changeMyPassword(newPassword: "${PASSWORD}", currentPassword: "${PASSWORD}")`],
  ])('to %s, neither fails, and no emailed link still works', async (_, change) => {
    const outcomes = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const [account] = await database.select().from(accounts);
      const token = await createReset(account?.email);
      const changed = new AbortController();
      const changing = run(`mutation { ${change(i)} { email } }`).finally(() => { changed.abort(); });
      const sending: Promise<string>[] = [];
      // Spread over the whole change, however long the password takes here, and once after it.
      while (!changed.signal.aborted) {
        sending.push(sendReset(token));
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      sending.push(sendReset(token));
      expect((await changing).code).toBe('ok');
      for (const code of await Promise.all(sending)) outcomes.add(code);
      const links = await database.select().from(resetLinks).where(eq(resetLinks.accountId, account?.id ?? ''));
      expect(links.every(({ revokedAt }) => revokedAt)).toBe(true);
      await database.delete(linkEmails);
    }
    // The limit isn't part of this, and anything else would be a deadlock.
    expect([...outcomes].sort()).toEqual(['LINK_ALREADY_EMAILED', 'RESET_LINK_REVOKED', 'ok']);
  });
});
