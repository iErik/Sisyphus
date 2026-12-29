import { inArray } from 'drizzle-orm';
import type { Database } from '../database/database.ts';
import type { Account } from './accounts.ts';
import { accounts } from './accounts-tables.ts';
import { requireAccount } from './permissions.ts';

export type ListedAccount = Pick<Account, 'id' | 'name' | 'email' | 'role'>;

/** Everyone in the workspace, by name. Any account may see this. */
export async function listAccounts(database: Database, asker: Account | undefined): Promise<ListedAccount[]> {
  requireAccount(asker);
  const { id, name, email, role } = accounts;
  return database.select({ id, name, email, role }).from(accounts).orderBy(name, email);
}

/** These accounts, in any order, such as those that issues are assigned to. Any account may see them. */
export async function loadAccounts(
  database: Database,
  asker: Account | undefined,
  ids: string[],
): Promise<ListedAccount[]> {
  requireAccount(asker);
  const { id, name, email, role } = accounts;
  return database.select({ id, name, email, role }).from(accounts).where(inArray(id, ids));
}
