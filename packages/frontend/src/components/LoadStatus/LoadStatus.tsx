import { Button } from '../Button/Button.tsx';

interface LoadStatusProps {
  query: { isFetching: boolean; data: unknown; error: Error | null; refetch: () => unknown };
  loading: string;
  /** What to say once it has loaded, if that isn't clear from the page. */
  loaded?: string | undefined;
  /** Only screen readers get `loading`, because the page shows it in another way. */
  isLoadingHidden?: boolean;
}

/** Says that something is loading, or why it failed, with a way to try again. */
export function LoadStatus({ query, loading, loaded, isLoadingHidden = false }: LoadStatusProps) {
  const hasData = query.data !== undefined;
  // A failed refresh keeps showing the data that was already there.
  const failure = hasData || query.isFetching ? null : query.error;
  return (
    <>
      {/* Always on the page, because screen readers only announce changes inside it. */}
      <p role="status" className={isLoadingHidden ? 'sr-only' : hasData ? undefined : 'text-muted'}>
        {hasData && loaded}
        {!hasData && !failure && loading}
      </p>
      {failure && (
        <div role="alert">
          <p className="text-danger">{failure.message}</p>
          <div className="mt-3">
            <Button look="secondary" onClick={() => void query.refetch()}>
              Try again
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
