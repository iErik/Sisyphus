import { queryOptions } from '@tanstack/react-query';
import type { Api } from './api.ts';

/** Whether the server still needs its first account. Until then, it also gives its public address. */
export type Setup = { needed: true; publicUrl: string } | { needed: false };

export function setupQuery(api: Api) {
  return queryOptions({
    queryKey: ['setup'],
    queryFn: ({ signal }) => api.get<Setup>('/auth/setup', signal),
    // Only this app changes the answer, by finishing the setup.
    staleTime: 'static',
  });
}
