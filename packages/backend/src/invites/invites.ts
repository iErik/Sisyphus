import { randomUUID } from 'node:crypto';
import { ONE_LINE } from '@sisyphus/shared';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Account } from '../accounts/accounts.ts';
import { createLinkToken } from '../accounts/link-tokens.ts';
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
  const { token, tokenHash } = createLinkToken();
  const now = Date.now();
  const invite = {
    id: randomUUID(),
    role,
    note: note || null,
    expiresAt: expiresAt ?? new Date(now + INVITE_LIMITS.days.default * DAY),
  };
  await database.insert(invites).values({ ...invite, tokenHash, createdBy, createdAt: new Date(now) });
  // Browsers keep what follows a `#` to themselves, so the token stays out of the logs of servers.
  return { invite, link: `${publicUrl}/invite#${token}` };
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
  return database.transaction(
    async (transaction) => {
      const invite = await lockOpenInvite(transaction, id);
      await transaction.update(invites).set({ revokedAt: new Date() }).where(eq(invites.id, id));
      return invite;
    },
    // Whoever waited for the lock has to see what the one before them saved.
    { isolationLevel: 'read committed' },
  );
}

/** Holds up everyone else who wants to change this invite, until the transaction ends. */
async function lockOpenInvite(transaction: Transaction, id: string): Promise<StoredInvite> {
  const [invite] = await transaction.select().from(invites).where(eq(invites.id, id)).for('update');
  return requireOpen(invite);
}

/** Gives the invite if it still works, or says why it doesn't. */
function requireOpen(invite: StoredInvite | undefined): StoredInvite {
  if (!invite) throw new ExpectedError('INVITE_UNKNOWN', 'There is no such invite.');
  if (invite.usedAt) throw new ExpectedError('INVITE_USED', 'This invite has already been used.');
  if (invite.revokedAt) throw new ExpectedError('INVITE_REVOKED', 'This invite has been revoked.');
  if (invite.expiresAt <= new Date()) throw new ExpectedError('INVITE_EXPIRED', 'This invite has expired.');
  return invite;
}
