import { useQuery } from '@tanstack/react-query';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { graphql } from '../../graphql/index.ts';
import { useApi } from '../../utils/api.ts';

const ServerVersion = graphql(`
  query ServerVersion {
    server {
      version
    }
  }
`);

/** Shows that the app reaches its server, until there are projects to show. */
export function HomePage() {
  const api = useApi();
  const version = useQuery({
    queryKey: ['server-version'],
    queryFn: ({ signal }) => api.query(ServerVersion, {}, signal),
  });
  return (
    <LoadStatus
      query={version}
      loading="Connecting to the server…"
      loaded={version.data && `Connected to Sisyphus ${version.data.server.version}`}
    />
  );
}
