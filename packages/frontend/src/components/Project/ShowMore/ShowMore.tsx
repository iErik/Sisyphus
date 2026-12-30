import { useEffect, useEffectEvent, useRef, type RefObject } from 'react';
import { useMoreIssues, type StatusWithIssues } from '../../../utils/issues.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';

interface ShowMoreProps {
  status: StatusWithIssues;
  prefix: string;
  /** The issues that are there, which can take the focus. */
  listRef: RefObject<HTMLElement | null>;
  /** What gets the focus if there turn out to be no others. */
  fallbackRef: RefObject<HTMLElement | null>;
  isHidden?: boolean;
}

/** Loads more issues of a status, and moves the focus to the first new one. It's gone once all are there. */
export function ShowMore({ status, prefix, listRef, fallbackRef, isHidden = false }: ShowMoreProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const more = useMoreIssues(prefix, status);
  const { isSuccess, isError, reset, variables: before = 0 } = more;
  const isGone = isHidden || status.issues.next === null;
  const moveFocus = useEffectEvent(() => {
    if (isHidden) return;
    // Someone may have gone elsewhere meanwhile. Without the button, nothing has the focus.
    const focused = document.activeElement;
    if (focused !== document.body && focused !== buttonRef.current) return;
    // The first new one is what someone wants to read next. There's none if others were deleted.
    const item = listRef.current?.children[before] as HTMLElement | undefined;
    const firstNew = item?.querySelector('a') ?? item;
    (firstNew ?? buttonRef.current ?? fallbackRef.current)?.focus();
  });
  // Runs once whenever it has succeeded, and never for a refresh.
  useEffect(() => {
    if (isSuccess) moveFocus();
  }, [isSuccess, before]);
  // So that an old error doesn't come back with the button.
  useEffect(() => {
    if (isGone && isError) reset();
  }, [isGone, isError, reset]);

  if (isGone) return null;
  return (
    <div className="grid justify-items-start gap-2 px-3.5 py-2">
      {more.error && <Notice kind="error" message={more.error.message} />}
      <Button
        ref={buttonRef}
        look="secondary"
        aria-label={`Show more issues in ${status.name}`}
        isBusy={more.isPending}
        onClick={more.start}
      >
        {more.isPending ? 'Loading…' : 'Show more'}
      </Button>
    </div>
  );
}
