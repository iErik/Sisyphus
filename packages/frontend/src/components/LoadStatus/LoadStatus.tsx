interface LoadStatusProps {
  query: { isFetching: boolean; data: unknown; error: Error | null; refetch: () => unknown };
  loading: string;
  /** What to say once it has loaded, if that isn't clear from the page. */
  loaded?: string | undefined;
}

/** Says that something is loading, or why it failed, with a way to try again. */
export function LoadStatus({ query, loading, loaded }: LoadStatusProps) {
  const hasData = query.data !== undefined;
  // A failed refresh keeps showing the data that was already there.
  const failure = hasData || query.isFetching ? null : query.error;
  return (
    <>
      {/* Always on the page, because screen readers only announce changes inside it. */}
      <p role="status" className={hasData ? undefined : 'text-muted'}>
        {hasData && loaded}
        {!hasData && !failure && loading}
      </p>
      {failure && (
        <div role="alert">
          <p className="text-danger">{failure.message}</p>
          <button
            type="button"
            className="mt-3 h-9 rounded-full bg-action px-4 font-semibold text-on-action"
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        </div>
      )}
    </>
  );
}
