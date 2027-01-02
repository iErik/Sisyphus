import { useEffect, useRef, type RefObject } from 'react';
import { useLoadMore, type StatusWithIssues } from '../../../utils/issues.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { IssuePlaceholder } from '../IssuePlaceholder/IssuePlaceholder.tsx';

interface LoadMoreProps {
  status: StatusWithIssues;
  variant: 'board' | 'list';
  listRef: RefObject<HTMLElement | null>;
  fallbackRef: RefObject<HTMLElement | null>;
  /** What scrolls, so loading starts when the end comes near the visible part. */
  rootRef: RefObject<HTMLElement | null>;
  isHidden?: boolean;
}

/** The end of a status's issues: loads more as it comes into view, with placeholders, failure and retry. */
export function LoadMore({ status, variant, listRef, fallbackRef, rootRef, isHidden = false }: LoadMoreProps) {
  const { stateOf, load, clearError } = useLoadMore();
  const { isLoading, error } = stateOf(status.id);
  const sentinelRef = useRef<HTMLDivElement>(null), retryRef = useRef<HTMLButtonElement>(null);
  const isHiddenRef = useRef(isHidden);
  const hasMore = status.issues.next !== null;
  useEffect(() => {
    isHiddenRef.current = isHidden;
    if ((isHidden || !hasMore) && error) clearError(status.id);
  }, [isHidden, hasMore, error, clearError, status.id]);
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
    if (!result || isHiddenRef.current) return;
    const focused = document.activeElement;
    if (focused !== document.body && focused !== retryRef.current) return;
    const item = result.after > result.before ? (listRef.current?.children[result.before] as HTMLElement | undefined) : undefined;
    const firstNew = item?.querySelector('a') ?? item;
    (firstNew ?? fallbackRef.current)?.focus();
  };

  if (isHidden || !hasMore) return null;
  return (
    <>
      <p role="status" className="sr-only">{isLoading ? `Loading more issues in ${status.name}…` : ''}</p>
      {isLoading && (
        <div aria-hidden="true" className={variant === 'board' ? 'mt-2 grid gap-2' : undefined}>
          {[0, 1].map((key) => <IssuePlaceholder key={key} shape={variant === 'board' ? 'card' : 'row'} />)}
        </div>
      )}
      {error && (
        <div className="grid justify-items-start gap-2 px-3.5 py-2">
          <Notice kind="error" message={error.message} />
          <Button ref={retryRef} look="secondary" isBusy={isLoading} aria-label={`Try again loading more issues in ${status.name}`} onClick={() => void onRetry()}>Try again</Button>
        </div>
      )}
      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
    </>
  );
}
