import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { groupsOf, useLoadMoreAtEnd, type StatusWithIssues } from '../../../utils/issues.ts';
import { showFocused, useRowKeys, useTabStop } from '../../../utils/row-keys.ts';
import { useScrollAnchor } from '../../../utils/scroll-anchor.ts';
import { FadedEdges } from '../FadedEdges/FadedEdges.tsx';
import { NoIssues } from '../NoIssues/NoIssues.tsx';
import { StatusTile } from '../StatusTile/StatusTile.tsx';
import { goToGroup, IssueGroup } from './IssueGroup/IssueGroup.tsx';

interface IssueListProps {
  project: { id: string; statuses: StatusWithIssues[] };
  prefix: string;
  /** The issue in the panel. */
  openId: string | undefined;
  /** Shared with the large window, so both follow the same collapsed groups. */
  isCollapsed: (status: StatusWithIssues) => boolean;
  setCollapsed: (status: StatusWithIssues, shouldCollapse: boolean) => void;
}

/**
 * A project's issues, grouped by status, below a tile for every status. The groups fill the rest of the page
 * and scroll on their own, so that the tiles stay in view.
 */
export function IssueList({
  project: { statuses },
  prefix,
  openId,
  isCollapsed,
  setCollapsed,
}: IssueListProps) {
  const groups = groupsOf(statuses);
  const tilesRef = useRef<HTMLUListElement>(null);
  const groupsRef = useRef<HTMLDivElement>(null);
  useRowKeys(groupsRef, useLoadMoreAtEnd());
  const setGroupsRef = useScrollAnchor(groupsRef, statuses);
  const shown = groups.flatMap((status) => (isCollapsed(status) ? [] : status.issues.issues.map((issue) => issue.id)));
  const { tabStop, onFocus } = useTabStop(shown, openId);
  const goTo = (status: StatusWithIssues) => {
    flushSync(() => {
      if (isCollapsed(status)) setCollapsed(status, false);
    });
    goToGroup(status);
  };
  if (groups.length === 0) {
    return (
      <div className="glass-list list-top-line grid flex-1 place-content-center rounded-[28px] p-5">
        <NoIssues />
      </div>
    );
  }
  return (
    <>
      {/* Larger than the tiles, because it would cut off their outline, which takes 4 pixels. */}
      <div className="relative -m-1.5 shrink-0">
        <ul
          ref={tilesRef}
          aria-label="Statuses"
          onFocus={showFocused}
          className="flex scroll-px-15.5 gap-2.5 overflow-x-auto p-1.5 scrollbar-quiet"
        >
          {statuses.map((status) => (
            <li key={status.id} className="min-w-40 flex-1">
              {status.issueCount > 0 ? (
                <StatusTile
                  status={status}
                  onOpen={() => {
                    goTo(status);
                  }}
                />
              ) : (
                <StatusTile status={status} isDimmed />
              )}
            </li>
          ))}
        </ul>
        <FadedEdges scrollRef={tilesRef} width="w-14" />
      </div>
      <div className="relative min-h-80 flex-1">
        {/* Apart from the space that it fills, so that a long list never makes the page longer. */}
        <div
          ref={setGroupsRef}
          onFocus={(event) => {
            onFocus(event);
            showFocused(event);
          }}
          className="glass-list absolute inset-0 isolate scroll-pt-11 scroll-pb-3 overflow-y-auto rounded-[28px] px-2.5 pb-3 [overflow-anchor:none] scrollbar-quiet"
        >
          {groups.map((status) => (
            <IssueGroup
              key={status.id}
              status={status}
              prefix={prefix}
              tabStop={tabStop}
              isCollapsed={isCollapsed(status)}
              onToggle={() => {
                setCollapsed(status, !isCollapsed(status));
              }}
              rootRef={groupsRef}
            />
          ))}
        </div>
        <div aria-hidden="true" className="list-top-line pointer-events-none absolute inset-px z-1 rounded-[27px]" />
      </div>
    </>
  );
}
