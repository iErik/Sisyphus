import { randomUUID } from 'node:crypto';
import { and, eq, getTableColumns, gt, isNull, type SQL } from 'drizzle-orm';
import type { Account } from '../accounts/accounts.ts';
import { accounts } from '../accounts/accounts-tables.ts';
import { createSecretLink, requireOpenLink } from '../accounts/link-tokens.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import type { Database } from '../database/database.ts';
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
  const { link, tokenHash } = createSecretLink(publicUrl, '/reset');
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
    await transaction
      .update(resetLinks)
      .set({ revokedAt: now })
      .where(and(eq(resetLinks.accountId, found.id), isOpen()));
    await transaction
      .insert(resetLinks)
      .values({ id, tokenHash, accountId: found.id, createdAt: now, expiresAt });
    return { account: found, expiresAt };
  }, READ_COMMITTED);
  console.log(`A reset link for account ${account.id} was created by ${creator}.`);
  return { resetLink: { id, email: account.email, expiresAt }, link };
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
  return database.transaction(async (transaction) => {
    const [link] = await transaction
      .select({ ...getTableColumns(resetLinks), email: accounts.email })
      .from(resetLinks)
      .innerJoin(accounts, eq(accounts.id, resetLinks.accountId))
      .where(eq(resetLinks.id, id))
      .for('update', { of: resetLinks });
    const { email, expiresAt } = requireOpenLink(link, 'RESET_LINK', {
      UNKNOWN: 'There is no such reset link.',
      USED: 'This reset link has already been used.',
      REVOKED: 'This reset link has been revoked, or replaced by a newer one.',
      EXPIRED: 'This reset link has expired.',
    });
    await transaction.update(resetLinks).set({ revokedAt: new Date() }).where(eq(resetLinks.id, id));
    return { id, email, expiresAt };
  }, READ_COMMITTED);
}
