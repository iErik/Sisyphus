import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';
import { RequestError } from '../../../utils/api.ts';
import type { KnownIssue } from '../../../utils/issue.ts';
import type { StatusWithIssues } from '../../../utils/issues.ts';
import { isFree, SCROLL_PROPS } from '../../../utils/row-keys.ts';
import { GLOWS } from '../../../utils/status-glows.ts';
import { Icon } from '../../Icon/Icon.tsx';
import { IssueDescription, MissingIssue } from '../IssueDetails/IssueDetails.tsx';
import { IssueMoreButton } from '../IssueMenu/IssueMenu.tsx';
import { IssueProperties } from '../IssueProperties/IssueProperties.tsx';

interface IssuePanelProps {
  id: string;
  prefix: string;
  /** What is known already, which can be more than `query` has. */
  issue: KnownIssue | undefined;
  query: UseQueryResult;
  statuses: StatusWithIssues[];
  /** Whether the server can't be reached, which the page says. */
  isLost: boolean;
  /** Undefined until the project is known. */
  isArchived: boolean | undefined;
  /** Whether this panel is the one showing the editor, rather than behind the large window. */
  isActive: boolean;
  /** What it's next to, such as “list”. */
  viewName: string;
  onExpand: () => void;
  onClose: () => void;
  onUnreachable: () => void;
}

/** One issue, next to any view. Escape closes it, wherever the focus is. */
export function IssuePanel({ id, prefix, issue, query, statuses, isLost, isArchived, isActive, viewName, onExpand, onClose, onUnreachable }: IssuePanelProps) {
  const isMissing = query.error instanceof RequestError && query.error.code === 'NOT_FOUND';
  const shown = isMissing ? undefined : issue;
  const detailsRef = useRef<HTMLDivElement>(null);
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape' && isFree(event)) onClose();
  });
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);
  return (
    <section
      aria-label={`Issue ${id}`}
      data-status={shown ? 'true' : undefined}
      className={`glass-panel flex h-full flex-col overflow-hidden rounded-[28px] ${shown ? GLOWS[shown.status.color] : ''}`}
    >
      <div className="flex items-center justify-between gap-3 pt-4.5 pr-4.5 pl-6">
        <span className="truncate text-xs">{id}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Expand issue"
            data-expand-issue
            onClick={onExpand}
            className="glass-round grid size-8.5 shrink-0 place-content-center rounded-full outline-primary focus-visible:outline-2"
          >
            <Icon name="expand" />
          </button>
          {shown && <IssueMoreButton issue={shown} />}
          <button
            type="button"
            aria-label="Close issue"
            onClick={onClose}
            className="glass-round grid size-8.5 shrink-0 place-content-center rounded-full outline-primary focus-visible:outline-2"
          >
            <Icon name="close" />
          </button>
        </div>
      </div>
      {isMissing ? (
        <MissingIssue viewName={viewName} onBack={onClose} />
      ) : (
        <>
          {shown && (
            <h2 className="px-6 pt-5 pb-5.5 text-[27px]/[31px] font-medium tracking-[-0.02em] wrap-anywhere">{shown.title}</h2>
          )}
          <div
            ref={detailsRef}
            {...SCROLL_PROPS}
            role="group"
            aria-label="Details"
            className="min-h-0 flex-1 overflow-y-auto rounded-b-[28px] px-6 pb-6 -outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2"
          >
            {shown && (
              <IssueProperties
                issue={shown}
                prefix={prefix}
                statuses={statuses}
                isArchived={isArchived}
                isLost={isLost}
              />
            )}
            <IssueDescription
              key={`${id}-${isActive ? 'active' : 'hidden'}`}
              id={id}
              issue={shown}
              query={query}
              isLost={isLost}
              isArchived={isArchived}
              isActive={isActive}
              fallbackFocusRef={detailsRef}
              onUnreachable={onUnreachable}
            />
          </div>
        </>
      )}
    </section>
  );
}
