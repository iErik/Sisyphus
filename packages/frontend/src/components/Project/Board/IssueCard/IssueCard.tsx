import type { ListedIssue, StatusWithIssues } from '../../../../utils/issues.ts';
import { ROW_PROPS } from '../../../../utils/row-keys.ts';
import { GLOWS } from '../../../../utils/status-glows.ts';
import { Assignee } from '../../Assignee/Assignee.tsx';
import { IssueTitle } from '../../IssueTitle/IssueTitle.tsx';
import { PriorityIcon } from '../../PriorityIcon/PriorityIcon.tsx';

interface IssueCardProps {
  issue: ListedIssue;
  status: Pick<StatusWithIssues, 'category' | 'color'>;
  /** Whether Tab moves the focus here. The arrow keys, J and K always do. */
  isTabStop: boolean;
  /** Whether it's the one in the panel. */
  isOpen: boolean;
}

/** One issue on the board. Active cards and the open one glow in the color of their status. */
export function IssueCard({ issue, status: { category, color }, isTabStop, isOpen }: IssueCardProps) {
  const { id, title, priority, assignee } = issue;
  return (
    <li
      {...ROW_PROPS}
      id={id}
      tabIndex={isTabStop ? 0 : -1}
      aria-current={isOpen || undefined}
      data-active={category === 'ACTIVE' || undefined}
      className={`glass-issue-card rounded-[20px] px-3.75 pt-3.5 pb-3.25 outline-offset-2 outline-primary focus-visible:outline-2 ${GLOWS[color]}`}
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
    </li>
  );
}
