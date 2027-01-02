import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query';
import { ACCOUNTS_KEY } from './accounts.ts';
import { useApi, type Api } from './api.ts';
import { clearIssueChanges } from './issue-changes.ts';
import { tellOtherTabs } from './other-tabs.ts';

export { ACCOUNTS_KEY };

export interface Account {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'member';
}

export interface Session {
  /** Whoever is signed in, or `null` when nobody is. */
  account: Account | null;
}

/** How the last session in this tab stopped, if there was one. */
export type LastSession = 'none' | 'ended' | 'signed-out';

/** Marks the request that signs out. */
export const SIGN_OUT_KEY = ['sign-out'];

export function isSigningOut(queryClient: QueryClient): boolean {
  return queryClient.isMutating({ mutationKey: SIGN_OUT_KEY }) > 0;
}

/** Waits for signing out, if someone is doing that now, and gives whether it worked. */
export function waitForSignOut(queryClient: QueryClient): Promise<boolean> | undefined {
  const mutations = queryClient.getMutationCache();
  const signOut = mutations.find({ mutationKey: SIGN_OUT_KEY, status: 'pending' });
  if (!signOut) return undefined;
  return new Promise((resolve) => {
    const stop = mutations.subscribe(() => {
      if (signOut.state.status === 'pending') return;
      stop();
      resolve(signOut.state.status === 'success');
    });
  });
}

/** Signs out on the server, which every tab of this browser shares, and tells the other tabs. */
export async function endSession(api: Api, queryClient?: QueryClient): Promise<void> {
  await api.post('/auth/sign-out');
  if (queryClient) clearIssueChanges(queryClient);
  tellOtherTabs(null);
}

/** Remembers who just signed in, here and in the other tabs. */
export function startSession(queryClient: QueryClient, api: Api, account: Account): void {
  clearIssueChanges(queryClient);
  queryClient.setQueryData(sessionQuery(api).queryKey, { account });
  tellOtherTabs(account);
}

/**
 * Asks the server again who is signed in, and tells the other tabs. For when it may have ended the
 * session of this browser, but someone else may also have signed in. Empties the cache first, because
 * what's in there belongs to the session before.
 */
export async function refreshSession(queryClient: QueryClient, api: Api): Promise<void> {
  clearIssueChanges(queryClient);
  queryClient.removeQueries();
  const { account } = await queryClient.query(sessionQuery(api));
  tellOtherTabs(account);
}

/** Shows the new name and email of whoever is signed in, here and in the other tabs. */
export function updateAccount(
  queryClient: QueryClient,
  api: Api,
  { name, email }: Pick<Account, 'name' | 'email'>,
): void {
  const account = queryClient.getQueryData(sessionQuery(api).queryKey)?.account;
  if (!account) return;
  const updated = { ...account, name, email };
  updateAccountHere(queryClient, api, updated);
  tellOtherTabs(updated);
}

/** Does the same for this tab only. The session, and what else is cached, stay. */
export function updateAccountHere(queryClient: QueryClient, api: Api, account: Account): void {
  const { queryKey } = sessionQuery(api);
  const before = queryClient.getQueryData(queryKey)?.account;
  if (before?.name === account.name && before.email === account.email) return;
  queryClient.setQueryData(queryKey, { account });
  // Forgets the list of people instead of only refreshing it, so that no page shows the old details.
  void queryClient.resetQueries({ queryKey: ACCOUNTS_KEY });
}

/** Whoever is signed in, with their latest details. For pages that need an account. */
export function useAccount(): Account {
  const { data } = useQuery(sessionQuery(useApi()));
  if (!data?.account) throw new Error('This page needs an account.');
  return data.account;
}

/** Who is signed in. Pages that need this ask here, so that they always agree. */
export function sessionQuery(api: Api) {
  return queryOptions({
    queryKey: ['session'],
    queryFn: ({ signal }) => api.get<Session>('/auth/session', signal),
    // The answer stays for as long as the cache does, so that everything in the cache belongs to
    // the same person. A session that ends gets a new cache: see `session-guard.ts`.
    staleTime: 'static',
    gcTime: Infinity,
  });
}

/**
 * Asks again who is signed in, and keeps the answer apart. If signing out then fails, the page still
 * belongs to the same person, and the next refused request has to notice that they aren't signed in.
 */
export function sessionCheckQuery(api: Api) {
  return { ...sessionQuery(api), queryKey: ['session-check'], staleTime: 0 };
}
