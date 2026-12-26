import { useQuery } from '@tanstack/react-query';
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
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['server-version'],
    queryFn: ({ signal }) => api.query(ServerVersion, {}, signal),
  });

  // A failed refresh keeps showing the data that was already there.
  const failure = data || isFetching ? null : error;
  return (
    <>
      {/* Always on the page, because screen readers only announce changes inside it. */}
      <p role="status" className={data ? undefined : 'text-muted'}>
        {data && `Connected to Sisyphus ${data.server.version}`}
        {!data && !failure && 'Connecting to the server…'}
      </p>
      {failure && (
        <div role="alert">
          <p className="text-danger">{failure.message}</p>
          <button
            type="button"
            className="mt-3 h-9 rounded-full bg-action px-4 font-semibold text-on-action"
            onClick={() => void refetch()}
          >
            Try again
          </button>
        </div>
      )}
    </>
  );
}
