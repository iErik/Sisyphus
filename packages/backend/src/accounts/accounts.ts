import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { accounts } from './accounts-tables.ts';
import { createAuth, type AuthSettings } from './auth.ts';

export type Account = Pick<typeof accounts.$inferSelect, 'id' | 'name' | 'email' | 'role'>;

export interface SignedIn {
  account: Account;
  /** The `Set-Cookie` header that keeps a browser signed in. It holds a signed token. */
  cookie: string;
}

const accountDetails = z.object({
  // PostgreSQL can't store some control characters, and the others don't belong in a name.
  name: z.string().trim().min(1).max(100).regex(/^\P{Cc}*$/u),
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(12).max(128),
});
export type AccountDetails = z.infer<typeof accountDetails>;

const RULES = {
  name: 'The name must have 1 to 100 characters, on one line.',
  email: 'The email must be a valid address.',
  password: 'The password must have 12 to 128 characters.',
};

/** Checks what someone sent for a new account. Drops any other field, such as a role. */
export function readAccountDetails(input: unknown): AccountDetails {
  const result = accountDetails.safeParse(input);
  if (result.success) return result.data;
  const wrong = new Set(result.error.issues.map(({ path }) => path[0]));
  const broken = Object.entries(RULES).filter(([field]) => wrong.has(undefined) || wrong.has(field));
  throw new ExpectedError('INVALID_INPUT', broken.map(([, rule]) => rule).join(' '));
}

/** Whether the installation is still empty, so that whoever arrives next becomes its admin. */
export async function isSetupNeeded(database: Database | Transaction): Promise<boolean> {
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
      // The library has to use this transaction. With a connection of its own, setups waiting for
      // the lock could take every connection, and the one holding it would wait forever.
      const { headers, response } = await createAuth(transaction, settings).api.signUpEmail({
        body: details,
        returnHeaders: true,
      });
      const [account] = await transaction
        .update(accounts)
        .set({ role: 'admin' })
        .where(eq(accounts.id, response.user.id))
        .returning({
          id: accounts.id,
          name: accounts.name,
          email: accounts.email,
          role: accounts.role,
        });
      const [cookie] = headers.getSetCookie();
      if (!account || !cookie) throw new Error('The library did not create an account and session');
      return { account, cookie };
    },
    // The check has to see an account that was saved while this waited for the lock.
    { isolationLevel: 'read committed' },
  );
}

async function refuseUnlessNeeded(database: Database | Transaction): Promise<void> {
  if (await isSetupNeeded(database)) return;
  throw new ExpectedError('SETUP_ALREADY_DONE', 'Sisyphus is already set up. Ask an admin for an invite.');
}
