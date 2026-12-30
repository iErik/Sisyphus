import { useId, useRef } from 'react';
import type { StatusWithIssues } from '../../../../utils/issues.ts';
import { ShowMore } from '../../ShowMore/ShowMore.tsx';
import { StatusDot } from '../../StatusDot/StatusDot.tsx';
import { IssueRow } from '../IssueRow/IssueRow.tsx';

interface IssueGroupProps {
  status: StatusWithIssues;
  prefix: string;
  /** The only issue that Tab moves the focus to. */
  tabStop: string | undefined;
  isCollapsed: boolean;
  onToggle: () => void;
}

/** The issues of one status. Its heading collapses and opens it. */
export function IssueGroup({ status, prefix, tabStop, isCollapsed, onToggle }: IssueGroupProps) {
  const { name, color, issueCount } = status;
  const id = useId();
  const headingRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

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
          {status.issues.issues.map((issue) => (
            <IssueRow key={issue.id} issue={issue} status={status} prefix={prefix} isTabStop={issue.id === tabStop} />
          ))}
        </ul>
      )}
      <ShowMore status={status} prefix={prefix} listRef={listRef} fallbackRef={headingRef} isHidden={isCollapsed} />
    </section>
  );
}
