import { useRef } from 'react';
import { useCollapsedGroups } from '../../../utils/collapsed-groups.ts';
import { groupsOf, type StatusWithIssues } from '../../../utils/issues.ts';
import { useRowKeys } from '../../../utils/row-keys.ts';
import { NoIssues } from '../NoIssues/NoIssues.tsx';
import { StatusTile } from '../StatusTile/StatusTile.tsx';
import { IssueGroup } from './IssueGroup/IssueGroup.tsx';

interface IssueListProps {
  project: { id: string; statuses: StatusWithIssues[] };
  prefix: string;
}

/** A project's issues, grouped by status, below a tile for every status. */
export function IssueList({ project: { id, statuses }, prefix }: IssueListProps) {
  const { isCollapsed, toggle } = useCollapsedGroups(id);
  const groups = groupsOf(statuses);
  const groupsRef = useRef<HTMLDivElement>(null);
  useRowKeys(groupsRef);
  if (groups.length === 0) {
    return (
      <div className="grid flex-1 place-content-center rounded-[28px] border border-line bg-card p-5">
        <NoIssues />
      </div>
    );
  }
  return (
    <>
      <ul aria-label="Statuses" className="flex gap-2.5">
        {statuses.map((status) => (
          <li key={status.id} className="min-w-0 flex-1">
            <StatusTile status={status} />
          </li>
        ))}
      </ul>
      <div ref={groupsRef} className="flex-1 rounded-[28px] border border-line bg-card px-2.5 pt-1 pb-3">
        {groups.map((status) => (
          <IssueGroup
            key={status.id}
            status={status}
            prefix={prefix}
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
