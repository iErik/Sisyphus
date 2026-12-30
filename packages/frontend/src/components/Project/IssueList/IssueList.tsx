import { useRef, useState } from 'react';
import { useCollapsedGroups } from '../../../utils/collapsed-groups.ts';
import { groupsOf, type StatusWithIssues } from '../../../utils/issues.ts';
import { useRowKeys } from '../../../utils/row-keys.ts';
import { NoIssues } from '../NoIssues/NoIssues.tsx';
import { StatusTile } from '../StatusTile/StatusTile.tsx';
import { IssueGroup } from './IssueGroup/IssueGroup.tsx';

interface IssueListProps {
  project: { id: string; statuses: StatusWithIssues[] };
  prefix: string;
  /** The issue in the panel. */
  openId: string | undefined;
}

/** A project's issues, grouped by status, below a tile for every status. */
export function IssueList({ project: { id, statuses }, prefix, openId }: IssueListProps) {
  const { isCollapsed, toggle } = useCollapsedGroups(id);
  const groups = groupsOf(statuses);
  const groupsRef = useRef<HTMLDivElement>(null);
  useRowKeys(groupsRef);
  // Tab goes to a single row, so that nobody has to go through all of them.
  const [lastFocused, setLastFocused] = useState<string>();
  const shown = groups.flatMap((status) => (isCollapsed(status) ? [] : status.issues.issues.map((issue) => issue.id)));
  const tabStop = [lastFocused, openId].find((one) => one && shown.includes(one)) ?? shown[0];
  if (groups.length === 0) {
    return (
      <div className="grid flex-1 place-content-center rounded-[28px] border border-line bg-card p-5">
        <NoIssues />
      </div>
    );
  }
  return (
    <>
      <ul
        aria-label="Statuses"
        // Scrolls with the keyboard if the tiles don't fit.
        tabIndex={0}
        className="flex shrink-0 gap-2.5 overflow-x-auto rounded-[20px] -outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2"
      >
        {statuses.map((status) => (
          <li key={status.id} className="min-w-40 flex-1">
            <StatusTile status={status} />
          </li>
        ))}
      </ul>
      <div
        ref={groupsRef}
        onFocus={({ target }) => {
          if (target.matches('[data-row]')) setLastFocused(target.id);
        }}
        className="flex-1 rounded-[28px] border border-line bg-card px-2.5 pt-1 pb-3"
      >
        {groups.map((status) => (
          <IssueGroup
            key={status.id}
            status={status}
            prefix={prefix}
            tabStop={tabStop}
            isCollapsed={isCollapsed(status)}
            onToggle={() => {
              toggle(status);
            }}
          />
        ))}
      </div>
    </>
  );
}
