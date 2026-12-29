import { useId } from 'react';
import type { StatusWithIssues } from '../../../../utils/issues.ts';
import { StatusDot } from '../../StatusDot/StatusDot.tsx';
import { IssueRow } from '../IssueRow/IssueRow.tsx';

interface IssueGroupProps {
  status: StatusWithIssues;
  isCollapsed: boolean;
  onToggle: () => void;
}

/** The issues of one status. Its heading collapses and opens it. */
export function IssueGroup({ status, isCollapsed, onToggle }: IssueGroupProps) {
  const { name, category, color, issueCount } = status;
  const id = useId();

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
        <ul aria-labelledby={id}>
          {status.issues.issues.map((issue) => (
            <IssueRow key={issue.id} issue={issue} category={category} />
          ))}
        </ul>
      )}
    </section>
  );
}
