import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { Api } from './api.ts';
import { tellOtherTabs } from './other-tabs.ts';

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

/** Signs out on the server, which every tab of this browser shares, and tells the other tabs. */
export async function endSession(api: Api): Promise<void> {
  await api.post('/auth/sign-out');
  tellOtherTabs(null);
}

/** Remembers who just signed in, here and in the other tabs. */
export function startSession(queryClient: QueryClient, api: Api, account: Account): void {
  queryClient.setQueryData(sessionQuery(api).queryKey, { account });
  tellOtherTabs(account.id);
}

/** Who is signed in. Pages that need this ask here, so that they always agree. */
export function sessionQuery(api: Api) {
  return queryOptions({
    queryKey: ['session'],
    queryFn: ({ signal }) => api.get<Session>('/auth/session', signal),
    // The answer stays for as long as the cache does, so that everything in the cache belongs to
    // the same person. A session that ends gets a new cache: see `query-client.ts`.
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
