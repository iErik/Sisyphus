import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, test } from 'vitest';
import { accounts, credentials, sessions } from '../accounts/accounts-tables.ts';
import type { Account } from '../accounts/accounts.ts';
import {
  ADA,
  browserHeaders,
  captureLog,
  expectNoSecrets,
  useAccountsApp,
} from '../testing/accounts-app.ts';
import { AUTH_SETTINGS } from '../testing/auth-settings.ts';
import { resetLinks } from './reset-links-tables.ts';
import { createResetLink, listOpenResetLinks, revokeResetLink } from './reset-links.ts';

const { database, post, ask } = useAccountsApp();
const DAY = 24 * 60 * 60 * 1000;
const GRACE = { id: 'grace', name: 'Grace', email: 'grace@example.com', role: 'member' } as const;
/** What the browser of Ada sends, who becomes a member in some tests. */
let headers: Record<string, string>;
let readLog: () => string;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
  const now = new Date();
  await database.insert(accounts).values({ ...GRACE, emailVerified: false, createdAt: now, updatedAt: now });
  readLog = captureLog();
});

interface Answer {
  data?: {
    createResetLink: { resetLink: { id: string; email: string; expiresAt: string }; link: string };
    resetLinks: unknown[];
  };
  errors?: { extensions: { code: string } }[];
}
const send = async (query: string, as = headers) => (await (await ask(query, as)).json()) as Answer;
const sendCreate = (email: string, as?: Record<string, string>) =>
  send(`mutation { createResetLink(email: "${email}") { resetLink { id email expiresAt } link } }`, as);
const sendList = (as?: Record<string, string>) => send('{ resetLinks { id email expiresAt } }', as);
const sendRevoke = (id: string, as?: Record<string, string>) =>
  send(`mutation { revokeResetLink(id: "${id}") { id email expiresAt } }`, as);
const codeOf = ({ errors }: Answer) => errors?.[0]?.extensions.code;

async function create(email: string = GRACE.email) {
  const { data } = await sendCreate(email);
  if (!data) throw new Error('The reset link was not created');
  return data.createResetLink;
}

describe('creating a reset link', () => {
  test.each([
    ['their own account', ADA.email],
    ['another account, in capitals', 'GRACE@example.com'],
  ])('lets an admin do it for %s, and stores and logs no token', async (_, email) => {
    const { resetLink, link } = await create(email);
    expect(link).toMatch(/^https:\/\/sisyphus\.example\.com\/reset#[\w-]{43}$/);
    expect(resetLink.email).toBe(email.toLowerCase());
    expect((await sendList()).data?.resetLinks).toEqual([resetLink]);

    const token = link.split('#')[1] ?? '';
    const stored = await database.select().from(resetLinks);
    const tokenHash = createHash('sha256').update(token).digest('hex');
    expect(stored).toMatchObject([{ id: resetLink.id, tokenHash, usedAt: null, revokedAt: null }]);
    expect(JSON.stringify(stored)).not.toContain(token);
    const [row] = stored;
    expect(Number(row?.expiresAt) - Number(row?.createdAt)).toBe(DAY);
    expect(new Date(resetLink.expiresAt)).toEqual(row?.expiresAt);
    const [session] = await database.select().from(sessions);
    expect(readLog()).toBe(
      `A reset link for account ${row?.accountId ?? ''} was created by account ${session?.userId ?? ''}.`,
    );
  });

  test("cancels the account's earlier ones, and changes nothing else", async () => {
    const passwords = await database.select().from(credentials);
    const other = await create(ADA.email);
    const first = await create();
    const second = await create();
    expect((await sendList()).data?.resetLinks).toEqual([other.resetLink, second.resetLink]);
    expect(codeOf(await sendRevoke(first.resetLink.id))).toBe('RESET_LINK_REVOKED');
    expect(await database.select().from(credentials)).toEqual(passwords);
  });

  test('leaves one that works when more requests do it at once than there are connections', async () => {
    const count = 3 * database.$client.options.max;
    const created = await Promise.all(Array.from({ length: count }, () => create()));
    const open = (await sendList()).data?.resetLinks;
    expect(open).toHaveLength(1);
    expect(created.map(({ resetLink }) => resetLink)).toContainEqual(open?.[0]);
    const stored = await database.select().from(resetLinks);
    expect(stored).toHaveLength(count);
    // Each link was created before the next one replaced it.
    expect(stored.filter(({ createdAt, revokedAt }) => revokedAt && revokedAt < createdAt)).toEqual([]);
  });

  test('refuses an email without an account', async () => {
    expect(codeOf(await sendCreate('nobody@example.com'))).toBe('NOT_FOUND');
    expect(readLog()).toBe('');
  });

  test('keeps the earlier link, and the token out of the log and the answer, when saving fails', async () => {
    const { resetLink } = await create(ADA.email);
    const before = readLog();
    await database.$client.query('alter table reset_link add constraint broken check (false) not valid');
    // Ada's fails while cancelling her earlier link, and Grace's while adding the first one.
    const answers = [await sendCreate(ADA.email), await sendCreate(GRACE.email)];
    await database.$client.query('alter table reset_link drop constraint broken');
    expect(answers.map(codeOf)).toEqual(['INTERNAL_SERVER_ERROR', 'INTERNAL_SERVER_ERROR']);
    const log = readLog().slice(before.length);
    expect(log).toContain('relation "reset_link" violates check constraint');
    for (const text of [log, JSON.stringify(answers)]) {
      expectNoSecrets(text);
      expect(text).not.toMatch(/[\w-]{43}/);
    }
    expect((await sendList()).data?.resetLinks).toEqual([resetLink]);
  });
});

test('revokes a link once, also when several admins do it at the same time', async () => {
  const { resetLink } = await create();
  const answers = await Promise.all(Array.from({ length: 10 }, () => sendRevoke(resetLink.id)));
  expect(answers.filter(({ data }) => data)).toEqual([{ data: { revokeResetLink: resetLink } }]);
  expect(answers.map(codeOf).filter((code) => code === 'RESET_LINK_REVOKED')).toHaveLength(9);
  expect((await sendList()).data?.resetLinks).toEqual([]);
});

test.each([
  ['used', { usedAt: new Date() }, 'RESET_LINK_USED'],
  ['revoked', { revokedAt: new Date() }, 'RESET_LINK_REVOKED'],
  ['expired', { expiresAt: new Date(0) }, 'RESET_LINK_EXPIRED'],
  ['unknown', { id: 'other' }, 'RESET_LINK_UNKNOWN'],
])('refuses to revoke a link that is %s', async (_, change, code) => {
  const { resetLink } = await create();
  await database.update(resetLinks).set(change);
  const before = await database.select().from(resetLinks);
  expect(codeOf(await sendRevoke(resetLink.id))).toBe(code);
  expect(await database.select().from(resetLinks)).toEqual(before);
});

test.each<[string, Account | undefined, string]>([
  ['a member', GRACE, 'NOT_ALLOWED'],
  ['someone signed out', undefined, 'NOT_SIGNED_IN'],
])('refuses %s who creates, lists or revokes reset links', async (_, asker, code) => {
  const { resetLink } = await create();
  const before = await database.select().from(resetLinks);
  await database.update(accounts).set({ role: 'member' });
  const as = asker ? headers : {};
  const answers = [
    await sendCreate(GRACE.email, as),
    await sendList(as),
    await sendRevoke(resetLink.id, as),
  ];
  expect(answers.map(codeOf)).toEqual([code, code, code]);

  // REST and MCP will use these without GraphQL.
  const { publicUrl } = AUTH_SETTINGS;
  const refusal = { code };
  await expect(createResetLink(database, publicUrl, asker, GRACE.email)).rejects.toMatchObject(refusal);
  await expect(listOpenResetLinks(database, asker)).rejects.toMatchObject(refusal);
  await expect(revokeResetLink(database, asker, resetLink.id)).rejects.toMatchObject(refusal);
  expect(await database.select().from(resetLinks)).toEqual(before);
});
