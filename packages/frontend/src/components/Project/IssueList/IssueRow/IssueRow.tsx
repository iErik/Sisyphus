import { Link } from '@tanstack/react-router';
import type { ListedIssue, StatusWithIssues } from '../../../../utils/issues.ts';
import { ROW_PROPS } from '../../../../utils/row-keys.ts';
import { GLOWS } from '../../../../utils/status-glows.ts';
import { Assignee } from '../../Assignee/Assignee.tsx';
import { IssueTitle } from '../../IssueTitle/IssueTitle.tsx';
import { PriorityIcon } from '../../PriorityIcon/PriorityIcon.tsx';

interface IssueRowProps {
  issue: ListedIssue;
  status: Pick<StatusWithIssues, 'category' | 'color'>;
  prefix: string;
  /** Whether Tab moves the focus here. The arrow keys, J and K always do. */
  isTabStop: boolean;
}

/** One issue in the list, which opens it in the panel. */
export function IssueRow({ issue, status, prefix, isTabStop }: IssueRowProps) {
  const { id, title, priority, assignee } = issue;
  return (
    <li>
      <Link
        {...ROW_PROPS}
        id={id}
        to="/projects/$prefix/issue/$id"
        params={{ prefix, id }}
        resetScroll={false}
        tabIndex={isTabStop ? 0 : -1}
        className={`flex h-10 items-center gap-3 rounded-[14px] border border-transparent bg-origin-border px-3.25 -outline-offset-2 outline-primary hover:bg-field focus-visible:outline-2 aria-[current=page]:border-card-glow aria-[current=page]:bg-field aria-[current=page]:bg-row-glow ${GLOWS[status.color]}`}
      >
        <PriorityIcon priority={priority} />
        <span className="min-w-16 shrink-0 text-xs text-muted">{id}</span>
        <span className="min-w-0 flex-1 truncate">
          <IssueTitle title={title} category={status.category} />
        </span>
        {assignee && <Assignee account={assignee} size={22} />}
      </Link>
    </li>
  );
}
