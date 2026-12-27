import { createHmac } from 'node:crypto';
import { and, eq, inArray, lt, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { addressAttempts, failedSignIns } from './accounts-tables.ts';

/** How many times one client address can try to sign in, and in how many seconds. */
export const ADDRESS_LIMIT = { max: 5, window: 60 };
/** The same for reset links, counted apart. */
export const RESET_ADDRESS_LIMIT = { max: 10, window: 60 };

const MAX_FAILURES = 10;
const FAILURES_WINDOW_MS = 15 * 60 * 1000;

/** The same error for both limits, so that it doesn't tell which one applied. */
export function tooManyAttempts(): ExpectedError {
  return new ExpectedError(
    'TOO_MANY_ATTEMPTS',
    'Too many attempts. Wait 15 minutes, then try again.',
  );
}

/**
 * Counts a failure for an email in advance, or refuses if it has too many. This has to happen before
 * the password is checked, or attempts sent at once would all get in before the first is counted.
 *
 * Gives a function that takes the failure back, for an attempt that turns out not to be one.
 */
export async function reserveFailure(
  database: Database,
  authSecret: string,
  email: string,
): Promise<() => Promise<void>> {
  const emailHash = hashEmail(authSecret, email);
  const now = new Date();
  const { count, startedAt } = failedSignIns;
  // A count of 0 is left over from a failure that is being taken back, so the 15 minutes start again.
  const isOver = or(eq(count, 0), lte(startedAt, new Date(now.getTime() - FAILURES_WINDOW_MS)));
  const [counted] = await database
    .insert(failedSignIns)
    .values({ emailHash, count: 1, startedAt: now })
    .onConflictDoUpdate({
      target: failedSignIns.emailHash,
      set: {
        count: sql`case when ${isOver} then 1 else ${count} + 1 end`,
        startedAt: sql`case when ${isOver} then excluded.started_at else ${startedAt} end`,
      },
      setWhere: or(isOver, lt(count, MAX_FAILURES)),
    })
    .returning({ startedAt });
  if (!counted) throw tooManyAttempts();

  return async () => {
    // Leaves the count alone if it has started again since.
    const same = and(eq(failedSignIns.emailHash, emailHash), eq(startedAt, counted.startedAt));
    await database.update(failedSignIns).set({ count: sql`${count} - 1` }).where(same);
    // Otherwise the 15 minutes would run from this attempt, and not from the first failure.
    await database.delete(failedSignIns).where(and(same, eq(count, 0)));
  };
}

/** Lets someone who has a new password sign in at once, even after too many failures. */
export async function forgetFailures(
  transaction: Transaction,
  authSecret: string,
  email: string,
): Promise<void> {
  const emailHash = hashEmail(authSecret, email);
  await transaction.delete(failedSignIns).where(eq(failedSignIns.emailHash, emailHash));
}

function hashEmail(authSecret: string, email: string): string {
  // The prefix keeps this from ever matching a signature of something else.
  return createHmac('sha256', authSecret).update(`failed sign-in: ${email}`).digest('hex');
}

/**
 * Keeps made-up emails and addresses from piling up. The library deletes old addresses too, but
 * only when one of them comes back.
 */
export async function deleteOldCounts(database: Database): Promise<void> {
  const now = Date.now();
  const addressWindow = Math.max(ADDRESS_LIMIT.window, RESET_ADDRESS_LIMIT.window);
  // Skipping locked rows keeps deletions that run at once from waiting for each other.
  const oldFailures = database
    .select({ emailHash: failedSignIns.emailHash })
    .from(failedSignIns)
    .where(lte(failedSignIns.startedAt, new Date(now - FAILURES_WINDOW_MS)))
    .for('update', { skipLocked: true });
  const oldAddresses = database
    .select({ id: addressAttempts.id })
    .from(addressAttempts)
    .where(lte(addressAttempts.lastRequest, now - addressWindow * 1000))
    .for('update', { skipLocked: true });
  await database.delete(failedSignIns).where(inArray(failedSignIns.emailHash, oldFailures));
  await database.delete(addressAttempts).where(inArray(addressAttempts.id, oldAddresses));
}
