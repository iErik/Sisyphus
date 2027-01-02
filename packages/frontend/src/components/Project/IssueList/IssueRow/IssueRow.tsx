import { Link } from '@tanstack/react-router';
import type { ListedIssue, StatusWithIssues } from '../../../../utils/issues.ts';
import { ROW_PROPS } from '../../../../utils/row-keys.ts';
import { GLOWS } from '../../../../utils/status-glows.ts';
import { Assignee } from '../../Assignee/Assignee.tsx';
import { useIssueMenu } from '../../IssueMenu/IssueMenu.tsx';
import { IssueTitle } from '../../IssueTitle/IssueTitle.tsx';
import { PriorityIcon } from '../../PriorityIcon/PriorityIcon.tsx';

interface IssueRowProps {
  issue: ListedIssue;
  status: Pick<StatusWithIssues, 'category' | 'color'>;
  prefix: string;
  /** Whether Tab moves the focus here. The arrow keys, J and K always do. */
  isTabStop: boolean;
  /** The status to load more of when this is its last loaded issue. */
  moreAfter?: string | undefined;
}

/** One issue in the list, which opens it in the panel. */
export function IssueRow({ issue, status, prefix, isTabStop, moreAfter }: IssueRowProps) {
  const { id, title, priority, assignee } = issue;
  const { openAtPointer } = useIssueMenu();
  return (
    <li>
      <Link
        {...ROW_PROPS}
        id={id}
        to="/projects/$prefix/issue/$id"
        params={{ prefix, id }}
        activeOptions={{ includeSearch: false }}
        resetScroll={false}
        tabIndex={isTabStop ? 0 : -1}
        data-more-after={moreAfter}
        onContextMenu={(event) => {
          openAtPointer(issue, event);
        }}
        className={`glass-issue-row flex h-10 items-center gap-3 rounded-[20px] px-3.25 -outline-offset-2 outline-primary focus-visible:outline-2 ${GLOWS[status.color]}`}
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
