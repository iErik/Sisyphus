import { useLayoutEffect, useRef } from 'react';
import { slideForCard } from '../../../utils/board-scroll.ts';
import { useLoadMoreAtEnd, type StatusWithIssues } from '../../../utils/issues.ts';
import { showFocused, useRowKeys, useTabStop } from '../../../utils/row-keys.ts';
import { FadedEdges } from '../FadedEdges/FadedEdges.tsx';
import { NoIssues } from '../NoIssues/NoIssues.tsx';
import { BoardColumn } from './BoardColumn/BoardColumn.tsx';

interface BoardProps {
  statuses: StatusWithIssues[];
  prefix: string;
  /** The issue in the panel. */
  openId: string | undefined;
}

/**
 * A project's issues in a column for every status. The board fills the rest of the page, to both edges
 * of the window. It scrolls sideways, and each column on its own.
 */
export function Board({ statuses, prefix, openId }: BoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  useRowKeys(boardRef, useLoadMoreAtEnd());
  const shown = statuses.flatMap(({ issues }) => issues.issues.map(({ id }) => id));
  const { tabStop, onFocus } = useTabStop(shown, openId);
  const isEmpty = statuses.every(({ issueCount }) => issueCount === 0);
  useLayoutEffect(() => {
    if (openId === undefined) return;
    const board = boardRef.current;
    if (!board) return;
    const keepInView = () => {
      const card = document.getElementById(openId);
      if (!card || !board.contains(card)) return;
      const shift = slideForCard(card.getBoundingClientRect(), board.getBoundingClientRect());
      if (shift !== 0) board.scrollLeft += shift;
    };
    keepInView();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(keepInView);
    observer.observe(board);
    const card = document.getElementById(openId);
    if (card && board.contains(card)) observer.observe(card);
    return () => {
      observer.disconnect();
    };
  }, [openId, statuses]);
  return (
    <div className="relative -mx-6 min-h-80 flex-1">
      {/* Apart from the space that it fills, so that long columns never make the page longer. */}
      <div
        ref={boardRef}
        role="region"
        aria-label="Board"
        onFocus={(event) => {
          onFocus(event);
          showFocused(event);
        }}
        // The focused card scrolls the board. Without cards, the board itself takes the focus.
        tabIndex={isEmpty ? 0 : undefined}
        className="peer absolute inset-0 flex gap-3 scroll-px-11.5 overflow-x-auto px-6 -outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2"
      >
        {statuses.map((status) => (
          <BoardColumn key={status.id} status={status} prefix={prefix} tabStop={tabStop} />
        ))}
      </div>
      <FadedEdges scrollRef={boardRef} width="w-10" />
      {isEmpty && (
        <div className="pointer-events-none absolute inset-x-6 top-14 bottom-0 grid place-content-center">
          <NoIssues />
        </div>
      )}
    </div>
  );
}
