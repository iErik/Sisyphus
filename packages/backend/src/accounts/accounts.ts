import { ACCOUNT_LIMITS, accountDetails, type AccountDetails } from '@sisyphus/shared';
import { isAPIError } from 'better-auth/api';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { readInput } from '../read-input.ts';
import { accounts } from './accounts-tables.ts';
import { createAuth, readSessionCookie, type AuthSettings, type SessionCookie } from './auth.ts';

export type Account = Pick<typeof accounts.$inferSelect, 'id' | 'name' | 'email' | 'role'>;

/** Selects an `Account`, and leaves out what clients have no use for. */
export const accountColumns = {
  id: accounts.id,
  name: accounts.name,
  email: accounts.email,
  role: accounts.role,
};

export interface SignedIn extends SessionCookie {
  account: Account;
}

const MAX_NAME = ACCOUNT_LIMITS.name.max.toString();
const MIN_PASSWORD = ACCOUNT_LIMITS.password.min.toString();
const MAX_PASSWORD = ACCOUNT_LIMITS.password.max.toString();

/** What an error says when a detail of an account breaks its rule. */
export const ACCOUNT_RULES = {
  name: `The name must have 1 to ${MAX_NAME} characters, on one line.`,
  email: 'The email must be a valid address.',
  password: `The password must have ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`,
};

/** Checks what someone sent for a new account. Drops any other field, such as a role. */
export function readAccountDetails(input: unknown): AccountDetails {
  return readInput(accountDetails, ACCOUNT_RULES, input);
}

const newPassword = z.object({ password: accountDetails.shape.password });

/** Checks what someone sent as their new password. */
export function readNewPassword(input: unknown): string {
  return readInput(newPassword, { password: ACCOUNT_RULES.password }, input).password;
}

const credentials = z.object({
  email: accountDetails.shape.email,
  // Any length up to the limit, in case an older account has a password that is now too short.
  password: z.string().max(ACCOUNT_LIMITS.password.max),
});
export type Credentials = z.infer<typeof credentials>;

const CREDENTIALS_RULES = {
  email: ACCOUNT_RULES.email,
  password: `The password must be a text of up to ${MAX_PASSWORD} characters.`,
};

/** Checks what someone sent to sign in. */
export function readCredentials(input: unknown): Credentials {
  return readInput(credentials, CREDENTIALS_RULES, input);
}

export interface Setup {
  /** Whether there is no account yet, so that whoever arrives next becomes the admin. */
  needed: boolean;
  /** For whoever sets up the server, to check it. After that, it's nobody else's business. */
  publicUrl?: string;
}

/** What anyone may know about the setup of this server. */
export async function readSetup(database: Database, { publicUrl }: AuthSettings): Promise<Setup> {
  return (await isSetupNeeded(database)) ? { needed: true, publicUrl } : { needed: false };
}

async function isSetupNeeded(database: Database | Transaction): Promise<boolean> {
  return (await database.select({ id: accounts.id }).from(accounts).limit(1)).length === 0;
}

// Any number works, as long as nothing else locks the same one.
const SETUP_LOCK = 7201;

/** Creates the first account, makes it the admin, and signs it in. */
export async function createFirstAccount(
  database: Database,
  settings: AuthSettings,
  details: AccountDetails,
): Promise<SignedIn> {
  // Once setup is done, this refuses at once instead of waiting for the lock.
  await refuseUnlessNeeded(database);
  return database.transaction(
    async (transaction) => {
      // Holds up other setups, also those on other servers, until this one is saved or undone.
      await transaction.execute(sql`select pg_advisory_xact_lock(${SETUP_LOCK})`);
      await refuseUnlessNeeded(transaction);
      return createAccount(transaction, settings, details, 'admin');
    },
    // The check has to see an account that was saved while this waited for the lock.
    { isolationLevel: 'read committed' },
  );
}

/**
 * Creates an account and signs it in. The library has to use the caller's transaction. With a
 * connection of its own, requests waiting for a lock could take every connection, and the one holding
 * the lock would wait forever.
 */
export async function createAccount(
  transaction: Transaction,
  settings: AuthSettings,
  details: AccountDetails,
  role: Account['role'],
): Promise<SignedIn> {
  const { headers, response } = await createAuth(transaction, settings).api.signUpEmail({
    body: details,
    returnHeaders: true,
  });
  const [account] = await transaction
    .update(accounts)
    .set({ role })
    .where(eq(accounts.id, response.user.id))
    .returning(accountColumns);
  if (!account) throw new Error('The library did not create an account');
  return { account, ...readSessionCookie(headers) };
}

/**
 * Does something that creates an account, and says so if the email already has one. The library hides
 * that reason when two people use an email at the same moment, so this looks for the account itself.
 * That has to wait until the transaction is undone, because a failed one can't run any more queries.
 */
export async function explainEmailInUse<T>(
  database: Database,
  email: string,
  create: () => Promise<T>,
): Promise<T> {
  try {
    return await create();
  } catch (error) {
    if (!isAPIError(error)) throw error;
    if ((await database.$count(accounts, eq(accounts.email, email))) === 0) throw error;
    throw emailInUse();
  }
}

export const emailInUse = () =>
  new ExpectedError('EMAIL_IN_USE', 'This email already has an account.');

async function refuseUnlessNeeded(database: Database | Transaction): Promise<void> {
  if (await isSetupNeeded(database)) return;
  throw new ExpectedError('SETUP_ALREADY_DONE', 'Sisyphus is already set up. Ask an admin for an invite.');
}
