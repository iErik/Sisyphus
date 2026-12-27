import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { InvitesQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import type { Api } from './api.ts';

const Invites = graphql(`
  query Invites {
    invites {
      id
      note
      role
      expiresAt
    }
  }
`);

export type Invite = InvitesQuery['invites'][number];

const KEY = ['invites'];

/** The invites that still work, the newest first. Only admins may ask. */
export function invitesQuery(api: Api) {
  return queryOptions({
    queryKey: KEY,
    queryFn: ({ signal }) => api.query(Invites, {}, signal),
  });
}

/** Whether the list has this invite, as far as the page knows. */
export function isInviteListed(queryClient: QueryClient, id: string): boolean {
  const listed = queryClient.getQueryData<InvitesQuery>(KEY)?.invites ?? [];
  return listed.some((invite) => invite.id === id);
}

/** Takes an invite that stopped working off the list, without waiting for the server. */
export function unlistInvite(queryClient: QueryClient, id: string): void {
  queryClient.setQueryData<InvitesQuery>(
    KEY,
    (old) => old && { invites: old.invites.filter((invite) => invite.id !== id) },
  );
}

export function refreshInvites(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: KEY });
}
