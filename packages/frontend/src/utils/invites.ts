import { queryOptions } from '@tanstack/react-query';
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

/** The invites that still work, the newest first. Only admins may ask. */
export function invitesQuery(api: Api) {
  return queryOptions({
    queryKey: ['invites'],
    queryFn: ({ signal }) => api.query(Invites, {}, signal),
  });
}
