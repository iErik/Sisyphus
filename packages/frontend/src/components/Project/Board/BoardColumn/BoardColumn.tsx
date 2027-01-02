import { useId, useRef } from 'react';
import type { StatusWithIssues } from '../../../../utils/issues.ts';
import { COLUMN_PROPS } from '../../../../utils/row-keys.ts';
import { useScrollAnchor } from '../../../../utils/scroll-anchor.ts';
import { LoadMore } from '../../LoadMore/LoadMore.tsx';
import { StatusTile } from '../../StatusTile/StatusTile.tsx';
import { IssueCard } from '../IssueCard/IssueCard.tsx';

interface BoardColumnProps {
  status: StatusWithIssues;
  prefix: string;
  /** The only issue that Tab moves the focus to, which can be in another column. */
  tabStop: string | undefined;
}

/** The issues of one status, which scroll below its header. */
export function BoardColumn({ status, prefix, tabStop }: BoardColumnProps) {
  const id = useId();
  const cardsRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const setCardsRef = useScrollAnchor(cardsRef, status.issues);
  const hasIssues = status.issues.issues.length > 0;
  return (
    <section {...COLUMN_PROPS} aria-labelledby={id} className="flex h-full w-67.25 shrink-0 flex-col">
      <h2 id={id}>
        <StatusTile status={status} isDimmed={status.issueCount === 0} />
      </h2>
      {/*
        Wider than the cards by 6 pixels, enough for their outline and the open card's glow. Scrolling to a card
        leaves 6, also below the last one, because browsers round where they scroll to.
      */}
      <div
        ref={setCardsRef}
        role="group"
        aria-labelledby={id}
        tabIndex={-1}
        className="-mx-1.5 mt-0.5 min-h-0 flex-1 scroll-p-1.5 overflow-y-auto rounded-[22px] p-1.5 [overflow-anchor:none] -outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2"
      >
        {hasIssues && (
          <ul ref={listRef} aria-labelledby={id} className="grid gap-2">
            {status.issues.issues.map((issue, index) => (
              <IssueCard
                key={issue.id}
                issue={issue}
                status={status}
                prefix={prefix}
                isTabStop={issue.id === tabStop}
                moreAfter={status.issues.next !== null && index === status.issues.issues.length - 1 ? status.id : undefined}
              />
            ))}
          </ul>
        )}
        <LoadMore
          status={status}
          variant="board"
          listRef={listRef}
          fallbackRef={cardsRef}
          rootRef={cardsRef}
        />
      </div>
    </section>
  );
}
