import { randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { and, eq, getTableColumns, gt, isNull, type SQL } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { accounts, credentials, sessions } from '../accounts/accounts-tables.ts';
import { askLibrary, RESET_PATH, type Auth, type AuthSettings } from '../accounts/auth.ts';
import type { ClientAddressSource } from '../accounts/client-addresses.ts';
import { createSecretLink, hashLinkToken, requireOpenLink } from '../accounts/link-tokens.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import { deleteOldCounts, forgetFailures } from '../accounts/sign-in-limits.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { resetLinks } from './reset-links-tables.ts';

type StoredLink = typeof resetLinks.$inferSelect;
/** What admins see of a reset link, with the email of the account it's for. */
export type ResetLink = Pick<StoredLink, 'id' | 'expiresAt'> & Pick<Account, 'email'>;

export interface CreatedResetLink {
  resetLink: ResetLink;
  link: string;
}

const LIFETIME_MS = 24 * 60 * 60 * 1000;
// Whoever waited for a lock has to see what the one before them saved.
const READ_COMMITTED = { isolationLevel: 'read committed' } as const;

/** Creates a reset link for any account, and cancels its earlier ones. */
export async function createResetLink(
  database: Database,
  publicUrl: string,
  asker: Account | undefined,
  email: string,
): Promise<CreatedResetLink> {
  const { id } = requireAdmin(asker);
  return replaceLink(database, publicUrl, email, `account ${id}`);
}

/** Does the same without an admin. Only the command on the server may use this. */
export function createResetLinkOnServer(
  database: Database,
  publicUrl: string,
  email: string,
): Promise<CreatedResetLink> {
  return replaceLink(database, publicUrl, email, 'the server command');
}

/** Nobody can get the link again, because it isn't stored. */
async function replaceLink(
  database: Database,
  publicUrl: string,
  email: string,
  creator: string,
): Promise<CreatedResetLink> {
  const { link, tokenHash } = createSecretLink(publicUrl, 'reset');
  const id = randomUUID();
  const { account, expiresAt } = await database.transaction(async (transaction) => {
    // Makes others who create a link for this account wait, or both links would work. Signing in
    // doesn't have to wait for this kind of lock.
    const [found] = await transaction
      .select({ id: accounts.id, email: accounts.email })
      .from(accounts)
      .where(eq(accounts.email, email.trim().toLowerCase()))
      .for('no key update');
    if (!found) throw new ExpectedError('NOT_FOUND', 'There is no account with this email.');
    // Only now, so that a link is never created before the one it replaces.
    const now = new Date();
    const expiresAt = new Date(now.getTime() + LIFETIME_MS);
    await cancelResetLink(transaction, found.id, now);
    await transaction
      .insert(resetLinks)
      .values({ id, tokenHash, accountId: found.id, createdAt: now, expiresAt });
    return { account: found, expiresAt };
  }, READ_COMMITTED);
  console.log(`A reset link for account ${account.id} was created by ${creator}.`);
  return { resetLink: { id, email: account.email, expiresAt }, link };
}

/** Revokes the open reset link of an account, if it has one. */
export async function cancelResetLink(
  transaction: Transaction,
  accountId: string,
  now: Date,
): Promise<void> {
  await transaction
    .update(resetLinks)
    .set({ revokedAt: now })
    .where(and(eq(resetLinks.accountId, accountId), isOpen()));
}

function isOpen(): SQL | undefined {
  const { usedAt, revokedAt, expiresAt } = resetLinks;
  return and(isNull(usedAt), isNull(revokedAt), gt(expiresAt, new Date()));
}

/** The reset links that still work, by email. */
export async function listOpenResetLinks(
  database: Database,
  asker: Account | undefined,
): Promise<ResetLink[]> {
  requireAdmin(asker);
  return database
    .select({ id: resetLinks.id, email: accounts.email, expiresAt: resetLinks.expiresAt })
    .from(resetLinks)
    .innerJoin(accounts, eq(accounts.id, resetLinks.accountId))
    .where(isOpen())
    .orderBy(accounts.email);
}

/** Makes a reset link stop working. */
export async function revokeResetLink(
  database: Database,
  asker: Account | undefined,
  id: string,
): Promise<ResetLink> {
  requireAdmin(asker);
  return changeOpenLink(database, eq(resetLinks.id, id), async (transaction, { email, expiresAt }) => {
    await transaction.update(resetLinks).set({ revokedAt: new Date() }).where(eq(resetLinks.id, id));
    return { id, email, expiresAt };
  });
}

/**
 * Counts an attempt to use a reset link, or refuses if its address made too many. The error can say how
 * long to wait, because no other limit applies here that it could give away.
 */
export async function countResetAttempt(
  database: Database,
  auth: Auth,
  settings: AuthSettings,
  addressSource: ClientAddressSource,
): Promise<void> {
  await deleteOldCounts(database);
  const { status } = await askLibrary(auth, settings, RESET_PATH, addressSource, {});
  if (status === 429) {
    throw new ExpectedError('TOO_MANY_ATTEMPTS', 'Too many attempts. Wait a minute, then try again.');
  }
  if (status !== 404) throw new Error(`The library answered with ${status.toString()}`);
}

/**
 * Gives the reset link with this token. Fails if it doesn't work, and says why. `keepOpen` does the same
 * as for `findOpenInvite`.
 */
export async function findOpenResetLink(
  database: Database | Transaction,
  token: string,
  keepOpen = false,
): Promise<ResetLink> {
  const query = findLink(database, hasToken(token));
  const [link] = await (keepOpen ? query.for('share', { of: resetLinks }) : query);
  const { id, email, expiresAt } = requireOpen(link);
  return { id, email, expiresAt };
}

/**
 * Sets a new password with a reset link. Signs the account out everywhere and forgets its failed
 * sign-ins, but signs nobody in.
 */
export async function useResetLink(
  database: Database,
  { authSecret }: AuthSettings,
  token: string,
  newPassword: string,
): Promise<void> {
  await changeOpenLink(database, hasToken(token), async (transaction, { id, accountId, email }) => {
    const password = await hashPassword(newPassword);
    const now = new Date();
    const { rowCount } = await transaction
      .update(credentials)
      .set({ password, updatedAt: now })
      .where(eq(credentials.userId, accountId));
    if (rowCount !== 1) throw new Error('The account has no password to change');
    // Only after the password has changed, because `signIn` relies on that order.
    await transaction.delete(sessions).where(eq(sessions.userId, accountId));
    await forgetFailures(transaction, authSecret, email);
    await transaction.update(resetLinks).set({ usedAt: now }).where(eq(resetLinks.id, id));
  });
}

function hasToken(token: string): SQL {
  return eq(resetLinks.tokenHash, hashLinkToken(token));
}

/**
 * Changes a link, if it still works. Until that is saved, or undone because it failed, everyone else
 * who wants to change the same link waits.
 */
function changeOpenLink<T>(
  database: Database,
  which: SQL,
  change: (transaction: Transaction, link: FoundLink) => Promise<T>,
): Promise<T> {
  return database.transaction(async (transaction) => {
    const [link] = await findLink(transaction, which).for('update', { of: resetLinks });
    return change(transaction, requireOpen(link));
  }, READ_COMMITTED);
}

type FoundLink = StoredLink & Pick<Account, 'email'>;

function findLink(database: Database | Transaction, which: SQL) {
  return database
    .select({ ...getTableColumns(resetLinks), email: accounts.email })
    .from(resetLinks)
    .innerJoin(accounts, eq(accounts.id, resetLinks.accountId))
    .where(which);
}

/** Gives the link if it still works, or says why it doesn't. */
function requireOpen(link: FoundLink | undefined): FoundLink {
  return requireOpenLink(link, 'RESET_LINK', {
    UNKNOWN: 'There is no such reset link.',
    USED: 'This reset link has already been used.',
    REVOKED: 'This reset link has been revoked, or replaced by a newer one.',
    EXPIRED: 'This reset link has expired.',
  });
}
