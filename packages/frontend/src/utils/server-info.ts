import { useQuery } from '@tanstack/react-query';
import type { ServerInfoQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { useApi } from './api.ts';

const ServerInfo = graphql(`
  query ServerInfo {
    server {
      version
      sourceUrl
    }
  }
`);

export type ServerInfo = ServerInfoQuery['server'];

/** The server's version and source code. Nothing while it loads or if that fails, without an error. */
export function useServerInfo(): ServerInfo | undefined {
  const api = useApi();
  const { data } = useQuery({
    queryKey: ['server-info'],
    queryFn: ({ signal }) => api.query(ServerInfo, {}, signal),
    // Notices an update of the server without asking on every page.
    staleTime: 60_000,
  });
  return data?.server;
}
