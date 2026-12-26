import { randomUUID } from 'node:crypto';
import { ONE_LINE, type AccountDetails } from '@sisyphus/shared';
import { and, desc, eq, gt, isNull, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { createAccount, type Account, type SignedIn } from '../accounts/accounts.ts';
import { accounts } from '../accounts/accounts-tables.ts';
import type { AuthSettings } from '../accounts/auth.ts';
import { createSecretLink, hashLinkToken } from '../accounts/link-tokens.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { readInput } from '../read-input.ts';
import { invites } from './invites-tables.ts';

type StoredInvite = typeof invites.$inferSelect;
export type Invite = Pick<StoredInvite, 'id' | 'role' | 'note' | 'expiresAt'>;

export interface CreatedInvite {
  invite: Invite;
  link: string;
}

export const INVITE_LIMITS = { days: { default: 7, max: 30 }, note: { max: 100 } };

const DAY = 24 * 60 * 60 * 1000;
// The clock of whoever picks "30 days" can be a little ahead of ours.
const CLOCK_DIFFERENCE = 5 * 60 * 1000;

const inviteDetails = z.object({
  expiresAt: z.date().refine(isAllowedExpiry).nullish(),
  note: z.string().trim().max(INVITE_LIMITS.note.max).regex(ONE_LINE).nullish(),
});

const INVITE_RULES = {
  expiresAt: `The expiry date must be in the future, and at most ${INVITE_LIMITS.days.max.toString()} days away.`,
  note: `The note must have at most ${INVITE_LIMITS.note.max.toString()} characters, on one line.`,
};

function isAllowedExpiry(date: Date): boolean {
  const left = date.getTime() - Date.now();
  return left > 0 && left <= INVITE_LIMITS.days.max * DAY + CLOCK_DIFFERENCE;
}

/** Creates an invite and its link. Nobody can get the link again, because it isn't stored. */
export async function createInvite(
  database: Database,
  publicUrl: string,
  asker: Account | undefined,
  { role, ...details }: Pick<Invite, 'role'> & z.input<typeof inviteDetails>,
): Promise<CreatedInvite> {
  const { id: createdBy } = requireAdmin(asker);
  const { expiresAt, note } = readInput(inviteDetails, INVITE_RULES, details);
  const { link, tokenHash } = createSecretLink(publicUrl, '/invite');
  const now = Date.now();
  const invite = {
    id: randomUUID(),
    role,
    note: note || null,
    expiresAt: expiresAt ?? new Date(now + INVITE_LIMITS.days.default * DAY),
  };
  await database.insert(invites).values({ ...invite, tokenHash, createdBy, createdAt: new Date(now) });
  return { invite, link };
}

/** The invites that still work, the newest first. */
export async function listOpenInvites(
  database: Database,
  asker: Account | undefined,
): Promise<Invite[]> {
  requireAdmin(asker);
  const { id, role, note, expiresAt, usedAt, revokedAt, createdAt } = invites;
  return database
    .select({ id, role, note, expiresAt })
    .from(invites)
    .where(and(isNull(usedAt), isNull(revokedAt), gt(expiresAt, new Date())))
    .orderBy(desc(createdAt), id);
}

/** Makes the link of an open invite stop working. */
export async function revokeInvite(
  database: Database,
  asker: Account | undefined,
  id: string,
): Promise<Invite> {
  requireAdmin(asker);
  return changeOpenInvite(database, eq(invites.id, id), async (transaction, { role, note, expiresAt }) => {
    await transaction.update(invites).set({ revokedAt: new Date() }).where(eq(invites.id, id));
    return { id, role, note, expiresAt };
  });
}

/** Reads the token of an invite link. Anything else becomes a token that no invite has. */
export function readInviteToken(input: unknown): string {
  return z.object({ token: z.string() }).safeParse(input).data?.token ?? '';
}

/** Fails if the link with this token doesn't work, and says why. */
export async function checkInvite(database: Database, token: string): Promise<void> {
  const [invite] = await database.select().from(invites).where(hasToken(token));
  requireOpen(invite);
}

/** Creates an account with the role of an invite, signs it in, and uses up the invite. */
export async function acceptInvite(
  database: Database,
  settings: AuthSettings,
  token: string,
  details: AccountDetails,
): Promise<SignedIn> {
  try {
    return await changeOpenInvite(database, hasToken(token), async (transaction, { id, role }) => {
      const signedIn = await createAccount(transaction, settings, details, role);
      const use = { usedAt: new Date(), usedBy: signedIn.account.id };
      await transaction.update(invites).set(use).where(eq(invites.id, id));
      return signedIn;
    });
  } catch (error) {
    if (error instanceof ExpectedError) throw error;
    // Looking only now also finds an account that someone else created in the meantime.
    if ((await database.$count(accounts, eq(accounts.email, details.email))) === 0) throw error;
    throw new ExpectedError('EMAIL_IN_USE', 'This email already has an account.');
  }
}

function hasToken(token: string): SQL {
  return eq(invites.tokenHash, hashLinkToken(token));
}

/**
 * Changes an invite, if it still works. Until that is saved, or undone because it failed, everyone else
 * who wants to change the same invite waits.
 */
function changeOpenInvite<T>(
  database: Database,
  which: SQL,
  change: (transaction: Transaction, invite: StoredInvite) => Promise<T>,
): Promise<T> {
  return database.transaction(
    async (transaction) => {
      const [invite] = await transaction.select().from(invites).where(which).for('update');
      return change(transaction, requireOpen(invite));
    },
    // Whoever waited has to see what the one before them saved.
    { isolationLevel: 'read committed' },
  );
}

/** Gives the invite if it still works, or says why it doesn't. */
function requireOpen(invite: StoredInvite | undefined): StoredInvite {
  if (!invite) throw new ExpectedError('INVITE_UNKNOWN', 'There is no such invite.');
  if (invite.usedAt) throw new ExpectedError('INVITE_USED', 'This invite has already been used.');
  if (invite.revokedAt) throw new ExpectedError('INVITE_REVOKED', 'This invite has been revoked.');
  if (invite.expiresAt <= new Date()) throw new ExpectedError('INVITE_EXPIRED', 'This invite has expired.');
  return invite;
}
