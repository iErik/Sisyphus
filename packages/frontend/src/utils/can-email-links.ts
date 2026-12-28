import { queryOptions } from '@tanstack/react-query';
import { graphql } from '../graphql/index.ts';
import type { Api } from './api.ts';

const CanEmailLinks = graphql(`
  query CanEmailLinks {
    canEmailLinks
  }
`);

/** Whether the server has settings for sending email. Only admins may ask. */
export function canEmailLinksQuery(api: Api) {
  return queryOptions({
    queryKey: ['can-email-links'],
    queryFn: ({ signal }) => api.query(CanEmailLinks, {}, signal),
    // Notices new settings without asking for every link.
    staleTime: 60_000,
  });
}
