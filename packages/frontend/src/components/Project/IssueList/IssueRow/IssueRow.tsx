import type { ListedIssue, StatusWithIssues } from '../../../../utils/issues.ts';
import { ROW_PROPS } from '../../../../utils/row-keys.ts';
import { Avatar } from '../../../Avatar/Avatar.tsx';
import { PriorityIcon } from '../../PriorityIcon/PriorityIcon.tsx';

interface IssueRowProps {
  issue: ListedIssue;
  category: StatusWithIssues['category'];
}

const TITLES: Partial<Record<StatusWithIssues['category'], string>> = {
  DONE: 'text-muted',
  CANCELED: 'text-muted line-through',
};

/** One issue in the list. The arrow keys, J and K move the focus here, but Tab doesn't until it leads somewhere. */
export function IssueRow({ issue: { id, title, priority, assignee }, category }: IssueRowProps) {
  return (
    <li
      {...ROW_PROPS}
      className="flex h-10 items-center gap-3 rounded-[14px] px-3.5 -outline-offset-2 outline-primary focus-visible:outline-2"
    >
      <PriorityIcon priority={priority} />
      <span className="min-w-16 shrink-0 text-xs text-muted">{id}</span>
      <span className={`min-w-0 flex-1 truncate ${TITLES[category] ?? ''}`}>{title}</span>
      {assignee && (
        <span title={assignee.name}>
          <Avatar account={assignee} size={22} />
          <span className="sr-only">Assigned to {assignee.name}</span>
        </span>
      )}
    </li>
  );
}
