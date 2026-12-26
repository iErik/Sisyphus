import { ExpectedError } from '../errors.ts';
import type { Account } from './accounts.ts';

export const notSignedIn = () => new ExpectedError('NOT_SIGNED_IN', 'Sign in to do this.');

/** Gives the account that is asking, or refuses someone who isn't signed in. */
export function requireAccount(account: Account | undefined): Account {
  if (account) return account;
  throw notSignedIn();
}

/** Gives the account that is asking, or refuses anyone who isn't an admin. */
export function requireAdmin(account: Account | undefined): Account {
  const asker = requireAccount(account);
  if (asker.role === 'admin') return asker;
  throw new ExpectedError('NOT_ALLOWED', 'Only an admin can do this.');
}
