import { queryOptions } from '@tanstack/react-query';
import type { Api } from './api.ts';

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
