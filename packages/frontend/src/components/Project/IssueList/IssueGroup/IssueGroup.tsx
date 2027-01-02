import { useId, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { StatusWithIssues } from '../../../../utils/issues.ts';
import { LoadMore } from '../../LoadMore/LoadMore.tsx';
import { StatusDot } from '../../StatusDot/StatusDot.tsx';
import { IssueRow } from '../IssueRow/IssueRow.tsx';

interface IssueGroupProps {
  status: StatusWithIssues;
  prefix: string;
  /** The only issue that Tab moves the focus to. */
  tabStop: string | undefined;
  isCollapsed: boolean;
  onToggle: () => void;
  /** What scrolls the groups, so that the end of a group can tell when it comes into view. */
  rootRef: RefObject<HTMLElement | null>;
}

const groupIdOf = ({ id }: StatusWithIssues) => `group-${id}`;

/** Scrolls to the group of a status, and gives its heading the focus. */
export function goToGroup(status: StatusWithIssues): void {
  const group = document.getElementById(groupIdOf(status));
  group?.scrollIntoView({ block: 'start' });
  group?.querySelector('button')?.focus({ preventScroll: true });
}

/** The issues of one status. Its heading collapses and opens it, and stays in view above them. */
export function IssueGroup({ status, prefix, tabStop, isCollapsed, onToggle, rootRef }: IssueGroupProps) {
  const { name, color, issueCount } = status;
  const id = useId();
  const groupRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const onClick = () => {
    flushSync(onToggle);
    // If its heading was above its place, holding on to the top, it would now be out of view.
    if (!isCollapsed) groupRef.current?.scrollIntoView({ block: 'nearest' });
  };
  return (
    // The list leaves room above whatever it scrolls to, for this heading. The group needs none, and the heading only the space above it.
    <section ref={groupRef} id={groupIdOf(status)} aria-labelledby={id} className="-scroll-mt-11">
      <h2 id={id} className="list-heading sticky top-0 z-1 pt-1.5 text-xs">
        <button
          ref={headingRef}
          type="button"
          aria-expanded={!isCollapsed}
          onClick={onClick}
          className="flex h-8 w-full -scroll-mt-9.5 items-center gap-2.25 rounded-[14px] px-3.5 outline-primary hover:bg-hover-soft focus-visible:outline-2"
        >
          <StatusDot color={color} />
          <span className="min-w-0 truncate font-semibold">{name}</span>{' '}
          {isCollapsed && (
            <span className="ml-auto shrink-0">
              Show {issueCount} {issueCount === 1 ? 'issue' : 'issues'}
            </span>
          )}
        </button>
      </h2>
      {!isCollapsed && (
        <ul ref={listRef} aria-labelledby={id}>
          {status.issues.issues.map((issue, index) => (
            <IssueRow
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
        variant="list"
        listRef={listRef}
        fallbackRef={headingRef}
        rootRef={rootRef}
        isHidden={isCollapsed}
      />
    </section>
  );
}
