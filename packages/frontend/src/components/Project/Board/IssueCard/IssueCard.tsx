import type { StatusColor } from '../../../../graphql/graphql.ts';
import type { ListedIssue, StatusWithIssues } from '../../../../utils/issues.ts';
import { Assignee } from '../../Assignee/Assignee.tsx';
import { IssueTitle } from '../../IssueTitle/IssueTitle.tsx';
import { PriorityIcon } from '../../PriorityIcon/PriorityIcon.tsx';

/** What `bg-card-glow` and `border-card-glow` take their color from. */
const GLOWS: Record<StatusColor, string> = {
  GRAY: '[--card-glow:var(--color-status-gray)]',
  BLUE: '[--card-glow:var(--color-status-blue)]',
  GREEN: '[--card-glow:var(--color-status-green)]',
  YELLOW: '[--card-glow:var(--color-status-yellow)]',
  ORANGE: '[--card-glow:var(--color-status-orange)]',
  PINK: '[--card-glow:var(--color-status-pink)]',
  PURPLE: '[--card-glow:var(--color-status-purple)]',
  RED: '[--card-glow:var(--color-status-red)]',
};

interface IssueCardProps {
  issue: ListedIssue;
  status: Pick<StatusWithIssues, 'category' | 'color'>;
}

/** One issue on the board. Only active ones glow, in the color of their status. */
export function IssueCard({ issue: { id, title, priority, assignee }, status: { category, color } }: IssueCardProps) {
  const look = category === 'ACTIVE' ? `border-card-glow bg-card-glow ${GLOWS[color]}` : 'border-line';
  return (
    <li
      tabIndex={-1}
      className={`rounded-[18px] border bg-issue-card px-3.75 pt-3.5 pb-3.25 outline-offset-2 outline-primary focus-visible:outline-2 ${look}`}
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
