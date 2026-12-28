import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { ResetLinksQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import type { Api } from './api.ts';

const ResetLinks = graphql(`
  query ResetLinks {
    resetLinks {
      id
      email
      expiresAt
    }
  }
`);

export type ResetLink = ResetLinksQuery['resetLinks'][number];

const KEY = ['reset-links'];

/** The reset links that work, at most one for each account. Only admins may ask. */
export function resetLinksQuery(api: Api) {
  return queryOptions({
    queryKey: KEY,
    queryFn: ({ signal }) => api.query(ResetLinks, {}, signal),
  });
}

/** The link of this account, unless it has expired since the server answered. */
export function findResetLink(answer: ResetLinksQuery | undefined, email: string): ResetLink | undefined {
  return answer?.resetLinks.find((link) => link.email === email && Date.parse(link.expiresAt) > Date.now());
}

/** Lists a new link right away, in place of the account's earlier one, and refreshes the rest. */
export function listResetLink(queryClient: QueryClient, link: ResetLink): void {
  changeList(queryClient, (links) => [...links.filter(({ email }) => email !== link.email), link]);
}

/** Takes a link that stopped working off the list right away, and refreshes the rest. */
export function unlistResetLink(queryClient: QueryClient, id: string): void {
  changeList(queryClient, (links) => links.filter((link) => link.id !== id));
}

function changeList(queryClient: QueryClient, change: (links: ResetLink[]) => ResetLink[]): void {
  queryClient.setQueryData<ResetLinksQuery>(KEY, (old) => old && { resetLinks: change(old.resetLinks) });
  // Also drops an older answer that is still on its way.
  void queryClient.invalidateQueries({ queryKey: KEY });
}
