import { useId, useRef } from 'react';
import type { StatusWithIssues } from '../../../../utils/issues.ts';
import { COLUMN_PROPS } from '../../../../utils/row-keys.ts';
import { ShowMore } from '../../ShowMore/ShowMore.tsx';
import { StatusTile } from '../../StatusTile/StatusTile.tsx';
import { IssueCard } from '../IssueCard/IssueCard.tsx';

interface BoardColumnProps {
  status: StatusWithIssues;
  prefix: string;
  /** The only issue that Tab moves the focus to, which can be in another column. */
  tabStop: string | undefined;
  openId: string | undefined;
}

/** The issues of one status, which scroll below its header. */
export function BoardColumn({ status, prefix, tabStop, openId }: BoardColumnProps) {
  const id = useId();
  const cardsRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const hasIssues = status.issues.issues.length > 0;
  return (
    <section {...COLUMN_PROPS} aria-labelledby={id} className="flex h-full w-67.25 shrink-0 flex-col">
      <h2 id={id}>
        <StatusTile status={status} isDimmed={status.issueCount === 0} />
      </h2>
      {/*
        Wider than the cards, because it would cut off their outline, which takes 4 pixels. Scrolling to a card
        leaves 6, also below the last one, because browsers round where they scroll to.
      */}
      <div
        ref={cardsRef}
        role="group"
        aria-labelledby={id}
        tabIndex={-1}
        className="-mx-1 mt-1 min-h-0 flex-1 scroll-p-1.5 overflow-y-auto rounded-[22px] p-1 pb-1.5 -outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2"
      >
        {hasIssues && (
          <ul ref={listRef} aria-labelledby={id} className="grid gap-2">
            {status.issues.issues.map((issue) => (
              <IssueCard
                key={issue.id}
                issue={issue}
                status={status}
                isTabStop={issue.id === tabStop}
                isOpen={issue.id === openId}
              />
            ))}
          </ul>
        )}
        <ShowMore status={status} prefix={prefix} listRef={listRef} fallbackRef={cardsRef} />
      </div>
    </section>
  );
}
