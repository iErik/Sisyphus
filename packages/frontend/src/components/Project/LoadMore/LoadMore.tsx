import { useEffect, useRef, type RefObject } from 'react';
import { useLoadMore, type StatusWithIssues } from '../../../utils/issues.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';

interface LoadMoreProps {
  status: StatusWithIssues;
  /** Whether the placeholders take the shape of cards or list rows. */
  variant: 'board' | 'list';
  /** The issues that are there, where a retry puts the focus on the first new one. */
  listRef: RefObject<HTMLElement | null>;
  /** What gets the focus if a retry finds there are no others. */
  fallbackRef: RefObject<HTMLElement | null>;
  /** What scrolls, so loading starts when the end comes near the visible part. */
  rootRef: RefObject<HTMLElement | null>;
  isHidden?: boolean;
}

/** The end of a status's issues: loads more as it comes into view, with placeholders, failure and retry. */
export function LoadMore({ status, variant, listRef, fallbackRef, rootRef, isHidden = false }: LoadMoreProps) {
  const { stateOf, load, clearError } = useLoadMore();
  const { isLoading, error } = stateOf(status.id);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const hasMore = status.issues.next !== null;
  // Forgets an error once there is nothing left to load, as after a refresh. Not when it comes back later.
  useEffect(() => {
    if ((isHidden || !hasMore) && error) clearError(status.id);
  }, [isHidden, hasMore, error, clearError, status.id]);
  // A new observer after each load runs again if the end is still in view, so a short column fills up.
  useEffect(() => {
    if (isHidden || !hasMore || isLoading || error) return;
    const root = rootRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) void load(status.id); },
      { root, rootMargin: '0px 0px 160px 0px' },
    );
    observer.observe(sentinel);
    return () => { observer.disconnect(); };
  }, [isHidden, hasMore, isLoading, error, rootRef, load, status.id]);

  const onRetry = async () => {
    const result = await load(status.id);
    if (!result) return;
    // Someone may have gone elsewhere meanwhile. Without the button, nothing has the focus.
    const focused = document.activeElement;
    if (focused !== document.body && focused !== retryRef.current) return;
    if (result.after > result.before) {
      const item = listRef.current?.children[result.before] as HTMLElement | undefined;
      const firstNew = item?.querySelector('a') ?? item;
      (firstNew ?? fallbackRef.current)?.focus();
    } else {
      fallbackRef.current?.focus();
    }
  };

  if (isHidden || !hasMore) return null;
  return (
    <>
      {isLoading && (
        <>
          <div aria-hidden="true" className={variant === 'board' ? 'mt-2 grid gap-2' : undefined}>
            {[0, 1].map((key) => (variant === 'board' ? <BoardPlaceholder key={key} /> : <ListPlaceholder key={key} />))}
          </div>
          <p role="status" className="sr-only">Loading more issues in {status.name}…</p>
        </>
      )}
      {error && (
        <div className="grid justify-items-start gap-2 px-3.5 py-2">
          <Notice kind="error" message={error.message} />
          <Button ref={retryRef} look="secondary" aria-label={`Try again loading more issues in ${status.name}`} onClick={() => void onRetry()}>
            Try again
          </Button>
        </div>
      )}
      <div ref={sentinelRef} data-more={status.id} aria-hidden="true" className="h-px" />
    </>
  );
}

/** One card or row that takes the place of an issue while more load. */
const BoardPlaceholder = () => (
  <div className="glass-card-surface grid h-26 content-start gap-3.5 rounded-[20px] px-3.75 pt-4.5">
    <div className="h-2 w-10 rounded-full bg-placeholder" />
    <div className="h-3 w-48 rounded-full bg-placeholder" />
    <div className="h-2 w-18 rounded-full bg-placeholder" />
  </div>
);

const ListPlaceholder = () => (
  <div className="flex h-10 items-center gap-3 px-3.5">
    <div className="size-3.5 rounded-sm bg-placeholder" />
    <div className="h-2 w-16 rounded-full bg-placeholder" />
    <div className="h-3 w-65 rounded-full bg-placeholder" />
    <div className="ml-auto size-5.5 rounded-full bg-placeholder" />
  </div>
);
