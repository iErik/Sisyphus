import { ACCOUNT_LIMITS, accountDetails } from '@sisyphus/shared';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { and, eq, ne } from 'drizzle-orm';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import pg from 'pg';
import { z } from 'zod';
import { accountColumns, ACCOUNT_RULES, emailInUse, type Account } from '../accounts/accounts.ts';
import { accounts, credentials, sessions } from '../accounts/accounts-tables.ts';
import { notSignedIn, requireAccount, requireSession } from '../accounts/permissions.ts';
import type { Session } from '../accounts/sessions.ts';
import { reserveFailure } from '../accounts/sign-in-limits.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { readInput } from '../read-input.ts';
import { cancelResetLink } from '../reset-links/reset-links.ts';

// Everything here changes the account of whoever asks. Nothing accepts another account.

const { name, email, password } = accountDetails.shape;
const currentPassword = z.string().max(ACCOUNT_LIMITS.password.max);
const nameChange = z.object({ name });
const emailChange = z.object({ email, currentPassword });
const passwordChange = z.object({ newPassword: password, currentPassword });

const RULES = {
  name: ACCOUNT_RULES.name,
  email: ACCOUNT_RULES.email,
  newPassword: ACCOUNT_RULES.password,
  currentPassword: `The current password must be a text of up to ${ACCOUNT_LIMITS.password.max.toString()} characters.`,
};

export async function changeName(
  database: Database,
  asker: Account | undefined,
  input: z.input<typeof nameChange>,
): Promise<Account> {
  const { id } = requireAccount(asker);
  return updateAccount(database, id, readInput(nameChange, RULES, input));
}

/** Changes the email that someone signs in with. The new one works at once, and the old one stops. */
export async function changeEmail(
  database: Database,
  authSecret: string,
  session: Session | undefined,
  input: z.input<typeof emailChange>,
): Promise<Account> {
  const asker = requireSession(session);
  const { email, currentPassword } = readInput(emailChange, RULES, input);
  return withPassword(database, authSecret, asker, currentPassword, async (checkedHash) => {
    try {
      return await changeSignIn(database, asker, checkedHash, async (transaction, { id }) => {
        // Without this, two people who want each other's email would wait for each other forever.
        const others = and(eq(accounts.email, email), ne(accounts.id, id));
        if ((await transaction.$count(accounts, others)) > 0) throw emailInUse();
        return updateAccount(transaction, id, { email });
      });
    } catch (error) {
      // Someone else took it at the same moment.
      throw isDuplicate(error) ? emailInUse() : error;
    }
  });
}

/** Changes the password, and ends every session of the account except the one that asks. */
export async function changePassword(
  database: Database,
  authSecret: string,
  session: Session | undefined,
  input: z.input<typeof passwordChange>,
): Promise<Account> {
  const asker = requireSession(session);
  const { newPassword, currentPassword } = readInput(passwordChange, RULES, input);
  return withPassword(database, authSecret, asker, currentPassword, async (checkedHash) => {
    // Takes a while, so it happens before anything is locked.
    const hash = await hashPassword(newPassword);
    return changeSignIn(database, asker, checkedHash, async (transaction, account) => {
      await transaction
        .update(credentials)
        .set({ password: hash, updatedAt: new Date() })
        .where(eq(credentials.userId, account.id));
      // The password is locked, so a sign-in that starts its session after this waits, and is refused.
      await transaction
        .delete(sessions)
        .where(and(eq(sessions.userId, account.id), ne(sessions.id, asker.id)));
      return account;
    });
  });
}

/**
 * Checks the current password, and passes on the hash that it matched. A wrong one counts as a failed
 * sign-in, which is saved even when the change is undone.
 */
async function withPassword(
  database: Database,
  authSecret: string,
  asker: Session,
  currentPassword: string,
  change: (checkedHash: string) => Promise<Account>,
): Promise<Account> {
  // Another change in the same request may have replaced the email that the session came with.
  const [stored] = await database
    .select({ email: accounts.email, hash: credentials.password })
    .from(accounts)
    .innerJoin(credentials, eq(credentials.userId, accounts.id))
    // Whoever ended the session may have changed the password too. The old one isn't a wrong guess then.
    .innerJoin(sessions, eq(sessions.userId, accounts.id))
    .where(eq(sessions.id, asker.id));
  if (!stored?.hash) throw notSignedIn();
  const takeBack = await reserveFailure(database, authSecret, stored.email);
  let isFailure = false;
  try {
    const isRight = await verifyPassword({ password: currentPassword, hash: stored.hash });
    if (!isRight) throw wrongPassword();
    return await change(stored.hash);
  } catch (error) {
    isFailure = error instanceof ExpectedError && error.code === WRONG_PASSWORD;
    throw error;
  } finally {
    if (!isFailure) await takeBack();
  }
}

/**
 * Changes how someone signs in, and cancels their reset link. Everything is saved together, or nothing
 * is. Changes to one account wait for each other here, and one that comes too late is refused.
 */
function changeSignIn(
  database: Database,
  asker: Session,
  checkedHash: string,
  change: (transaction: Transaction, account: Account) => Promise<Account>,
): Promise<Account> {
  return database.transaction(
    async (transaction) => {
      // Signing in doesn't have to wait for this kind of lock.
      const [account] = await transaction
        .select(accountColumns)
        .from(accounts)
        .where(eq(accounts.id, asker.account.id))
        .for('no key update');
      if (!account) throw notSignedIn();
      // Before locking the password, as a reset does. In another order, the two could wait for each
      // other forever.
      await cancelResetLink(transaction, account.id, new Date());
      const [current] = await transaction
        .select({ hash: credentials.password })
        .from(credentials)
        .where(eq(credentials.userId, account.id))
        .for('no key update');
      if ((await transaction.$count(sessions, eq(sessions.id, asker.id))) === 0) throw notSignedIn();
      if (current?.hash !== checkedHash) throw wrongPassword();
      return change(transaction, account);
    },
    // Whoever waited has to see what the one before them saved.
    { isolationLevel: 'read committed' },
  );
}

async function updateAccount(
  database: Database | Transaction,
  id: string,
  change: Partial<Pick<Account, 'name' | 'email'>>,
): Promise<Account> {
  const [account] = await database
    .update(accounts)
    .set({ ...change, updatedAt: new Date() })
    .where(eq(accounts.id, id))
    .returning(accountColumns);
  // The account was deleted in the meantime.
  if (!account) throw notSignedIn();
  return account;
}

const WRONG_PASSWORD = 'WRONG_PASSWORD';
const wrongPassword = () => new ExpectedError(WRONG_PASSWORD, 'The current password is wrong.');

/** Whether PostgreSQL refused something because it already exists. */
function isDuplicate(error: unknown): boolean {
  const cause = error instanceof DrizzleQueryError ? error.cause : undefined;
  return cause instanceof pg.DatabaseError && cause.code === '23505';
}
