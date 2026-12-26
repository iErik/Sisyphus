import { useQuery } from '@tanstack/react-query';
import { graphql } from '../graphql/index.ts';
import { useServer } from '../server/server.ts';

const ServerVersion = graphql(`
  query ServerVersion {
    server {
      version
    }
  }
`);

/** Shows that the app reaches its server, until there are projects to show. */
export function HomePage() {
  const server = useServer();
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['server-version'],
    queryFn: ({ signal }) => server.query(ServerVersion, {}, signal),
  });

  if (data) return <p>Connected to Sisyphus {data.server.version}</p>;
  if (!error || isFetching) return <p className="text-muted">Connecting to the server…</p>;
  return (
    <div role="alert">
      <p className="text-danger">{error.message}</p>
      <button
        type="button"
        className="mt-3 h-9 rounded-full bg-action px-4 font-semibold text-on-action"
        onClick={() => void refetch()}
      >
        Try again
      </button>
    </div>
  );
}
