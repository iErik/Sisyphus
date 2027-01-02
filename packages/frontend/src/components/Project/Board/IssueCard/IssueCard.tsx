import { Link } from '@tanstack/react-router';
import type { ListedIssue, StatusWithIssues } from '../../../../utils/issues.ts';
import { ROW_PROPS } from '../../../../utils/row-keys.ts';
import { GLOWS } from '../../../../utils/status-glows.ts';
import { Assignee } from '../../Assignee/Assignee.tsx';
import { useIssueMenu } from '../../IssueMenu/IssueMenu.tsx';
import { IssueTitle } from '../../IssueTitle/IssueTitle.tsx';
import { PriorityIcon } from '../../PriorityIcon/PriorityIcon.tsx';

interface IssueCardProps {
  issue: ListedIssue;
  status: Pick<StatusWithIssues, 'category' | 'color'>;
  prefix: string;
  /** Whether Tab moves the focus here. The arrow keys, J and K always do. */
  isTabStop: boolean;
  /** The status to load more of when this is its last loaded issue. */
  moreAfter?: string | undefined;
}

/** One issue on the board, which opens it in the panel. Active cards and the open one glow in the color of their status. */
export function IssueCard({ issue, status: { category, color }, prefix, isTabStop, moreAfter }: IssueCardProps) {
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
        data-active={category === 'ACTIVE' || undefined}
        data-more-after={moreAfter}
        onContextMenu={(event) => {
          openAtPointer(issue, event);
        }}
        className={`glass-issue-card block rounded-[20px] px-3.75 pt-3.5 pb-3.25 outline-offset-2 outline-primary focus-visible:outline-2 ${GLOWS[color]}`}
      >
        <div className="flex items-center justify-between text-xs text-muted">
          {id} <PriorityIcon priority={priority} />
        </div>
        <p className="mt-2.25 font-medium wrap-anywhere">
          <IssueTitle title={title} category={category} />
        </p>
        {assignee && (
          <div className="mt-3 flex justify-end">
            <Assignee account={assignee} size={20} />
          </div>
        )}
      </Link>
    </li>
  );
}
