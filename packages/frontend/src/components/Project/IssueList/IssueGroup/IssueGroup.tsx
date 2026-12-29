import { useEffect, useId, useRef } from 'react';
import { useMoreIssues, type StatusWithIssues } from '../../../../utils/issues.ts';
import { Button } from '../../../Button/Button.tsx';
import { Notice } from '../../../Notice/Notice.tsx';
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
  const headingRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const more = useMoreIssues(prefix, status);
  const { isSuccess, variables: before = 0 } = more;

  // Runs once whenever "Show more" has succeeded, and never for a refresh.
  useEffect(() => {
    if (!isSuccess) return;
    // Someone may have gone elsewhere meanwhile. Without the button, nothing has the focus.
    const focused = document.activeElement;
    if (focused !== document.body && focused !== buttonRef.current) return;
    // The first new one is what someone wants to read next. There's none if others were deleted.
    const firstNew = listRef.current?.children[before] as HTMLElement | undefined;
    (firstNew ?? buttonRef.current ?? headingRef.current)?.focus();
  }, [isSuccess, before]);

  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="pt-1.5 text-xs">
        <button
          ref={headingRef}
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
        <ul ref={listRef} aria-labelledby={id}>
          {issues.map((issue) => (
            <IssueRow key={issue.id} issue={issue} category={category} />
          ))}
        </ul>
      )}
      {!isCollapsed && next !== null && (
        <div className="grid justify-items-start gap-2 px-3.5 py-2">
          {more.error && <Notice kind="error" message={more.error.message} />}
          <Button
            ref={buttonRef}
            look="secondary"
            aria-label={`Show more issues in ${name}`}
            isBusy={more.isPending}
            onClick={more.start}
          >
            {more.isPending ? 'Loading…' : 'Show more'}
          </Button>
        </div>
      )}
    </section>
  );
}
