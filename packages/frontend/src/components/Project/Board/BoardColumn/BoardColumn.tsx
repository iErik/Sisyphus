import { useId, useRef } from 'react';
import type { StatusWithIssues } from '../../../../utils/issues.ts';
import { ShowMore } from '../../ShowMore/ShowMore.tsx';
import { StatusTile } from '../../StatusTile/StatusTile.tsx';
import { IssueCard } from '../IssueCard/IssueCard.tsx';

interface BoardColumnProps {
  status: StatusWithIssues;
  prefix: string;
}

/** The issues of one status, which scroll below its header. */
export function BoardColumn({ status, prefix }: BoardColumnProps) {
  const id = useId();
  const cardsRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const hasIssues = status.issues.issues.length > 0;
  return (
    <section aria-labelledby={id} className="flex h-full w-67.25 shrink-0 flex-col">
      <h2 id={id}>
        <StatusTile status={status} />
      </h2>
      {/* Wider than the cards, because it would cut off their outline. */}
      <div
        ref={cardsRef}
        role="group"
        aria-labelledby={id}
        // Scrolls with the keyboard, which no card can do yet.
        tabIndex={hasIssues ? 0 : undefined}
        className="-mx-1 mt-1 min-h-0 flex-1 overflow-y-auto rounded-[22px] p-1 -outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2"
      >
        {hasIssues && (
          <ul ref={listRef} aria-labelledby={id} className="grid gap-2">
            {status.issues.issues.map((issue) => (
              <IssueCard key={issue.id} issue={issue} status={status} />
            ))}
          </ul>
        )}
        <ShowMore status={status} prefix={prefix} listRef={listRef} fallbackRef={cardsRef} />
      </div>
    </section>
  );
}
