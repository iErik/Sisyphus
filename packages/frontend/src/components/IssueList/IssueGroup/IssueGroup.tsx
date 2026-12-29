import { useEffect, useId, useRef } from 'react';
import { useMoreIssues, type StatusWithIssues } from '../../../utils/issues.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { StatusDot } from '../../StatusDot/StatusDot.tsx';
import { IssueRow } from '../IssueRow/IssueRow.tsx';

interface IssueGroupProps {
  status: StatusWithIssues;
  prefix: string;
  isCollapsed: boolean;
  onToggle: () => void;
}

/** The issues of one status. Its heading collapses and opens it. */
export function IssueGroup({ status, prefix, isCollapsed, onToggle }: IssueGroupProps) {
  const { name, category, color, issueCount } = status;
  const { issues, next } = status.issues;
  const id = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  /** How many issues there were before "Show more", until the focus has moved to the first new one. */
  const lengthBefore = useRef<number>(undefined);
  /** Knows about a first click right away, while `isPending` only does after the next render. */
  const isLoading = useRef(false);
  const more = useMoreIssues(prefix, status);

  useEffect(() => {
    const before = lengthBefore.current;
    if (before === undefined || issues.length <= before) return;
    lengthBefore.current = undefined;
    // Someone may have gone elsewhere meanwhile. Without the button, nothing has the focus.
    const focused = document.activeElement;
    if (focused !== document.body && focused !== buttonRef.current) return;
    (listRef.current?.children[before] as HTMLElement | undefined)?.focus();
  }, [issues.length]);

  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="pt-1.5 text-xs">
        <button
          type="button"
          aria-expanded={!isCollapsed}
          onClick={onToggle}
          className="flex h-8 w-full items-center gap-2.25 rounded-[14px] px-3.5 outline-primary hover:bg-field focus-visible:outline-2"
        >
          <StatusDot color={color} />
          <span className="min-w-0 truncate font-semibold">{name}</span>{' '}
          {isCollapsed && (
            <span className="ml-auto shrink-0">
              Show {issueCount} {issueCount === 1 ? 'issue' : 'issues'}
            </span>
          )}
        </button>
      </h2>
      {!isCollapsed && (
        <>
          <ul ref={listRef} aria-labelledby={id}>
            {issues.map((issue) => (
              <IssueRow key={issue.id} issue={issue} category={category} />
            ))}
          </ul>
          {more.error && (
            <div className="px-3.5 py-2">
              <Notice kind="error" message={more.error.message} />
            </div>
          )}
          {next !== null && (
            <div className="px-3.5 py-2">
              <Button
                ref={buttonRef}
                look="secondary"
                aria-label={`Show more issues in ${name}`}
                isBusy={more.isPending}
                onClick={() => {
                  if (isLoading.current) return;
                  isLoading.current = true;
                  lengthBefore.current = issues.length;
                  more.mutate(undefined, {
                    onError: () => {
                      lengthBefore.current = undefined;
                    },
                    onSettled: () => {
                      isLoading.current = false;
                    },
                  });
                }}
              >
                {more.isPending ? 'Loading…' : 'Show more'}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
