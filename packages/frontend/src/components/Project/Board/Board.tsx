import type { StatusWithIssues } from '../../../utils/issues.ts';
import { NoIssues } from '../NoIssues/NoIssues.tsx';
import { BoardColumn } from './BoardColumn/BoardColumn.tsx';

interface BoardProps {
  statuses: StatusWithIssues[];
  prefix: string;
}

/**
 * A project's issues in a column for every status. The board fills the rest of the page, to both edges
 * of the window. It scrolls sideways, and each column on its own.
 */
export function Board({ statuses, prefix }: BoardProps) {
  const isEmpty = statuses.every(({ issueCount }) => issueCount === 0);
  return (
    <div className="relative -mx-6 min-h-80 flex-1">
      {/* Apart from the space that it fills, so that long columns never make the page longer. */}
      <div
        role="region"
        aria-label="Board"
        // Columns with issues take the focus themselves, and scroll the board too.
        tabIndex={isEmpty ? 0 : undefined}
        className="absolute inset-0 flex gap-3 overflow-x-auto px-6 -outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2"
      >
        {statuses.map((status) => (
          <BoardColumn key={status.id} status={status} prefix={prefix} />
        ))}
      </div>
      {isEmpty && (
        <div className="pointer-events-none absolute inset-x-6 top-14 bottom-0 grid place-content-center">
          <NoIssues />
        </div>
      )}
    </div>
  );
}
