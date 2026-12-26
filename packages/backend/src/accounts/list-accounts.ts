import type { Database } from '../database/database.ts';
import type { Account } from './accounts.ts';
import { accounts } from './accounts-tables.ts';
import { requireAccount } from './permissions.ts';

export type ListedAccount = Pick<Account, 'name' | 'email' | 'role'>;

/** Everyone in the workspace, by name. Any account may see this. */
export async function listAccounts(database: Database, asker: Account | undefined): Promise<ListedAccount[]> {
  requireAccount(asker);
  const { name, email, role } = accounts;
  return database.select({ name, email, role }).from(accounts).orderBy(name, email);
}
