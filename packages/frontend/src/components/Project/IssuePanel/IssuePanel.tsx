import type { UseQueryResult } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useEffectEvent } from 'react';
import { RequestError } from '../../../utils/api.ts';
import type { KnownIssue } from '../../../utils/issue.ts';
import type { ProjectView } from '../../../utils/project-view.ts';
import { isFree, SCROLL_PROPS } from '../../../utils/row-keys.ts';
import { GLOWS } from '../../../utils/status-glows.ts';
import { Avatar } from '../../Avatar/Avatar.tsx';
import { Button } from '../../Button/Button.tsx';
import { Icon } from '../../Icon/Icon.tsx';
import { LoadStatus } from '../../LoadStatus/LoadStatus.tsx';
import { PriorityIcon } from '../PriorityIcon/PriorityIcon.tsx';
import { StatusDot } from '../StatusDot/StatusDot.tsx';

interface IssuePanelProps {
  id: string;
  prefix: string;
  /** What is known already, which can be more than `query` has. */
  issue: KnownIssue | undefined;
  query: UseQueryResult;
  /** Whether the server can't be reached, which the page says. */
  isLost: boolean;
  view: ProjectView;
  onClose: () => void;
}

/** One issue, next to the list or the board. Escape closes it, wherever the focus is. */
export function IssuePanel({ id, prefix, issue, query, isLost, view, onClose }: IssuePanelProps) {
  const isMissing = query.error instanceof RequestError && query.error.code === 'NOT_FOUND';
  const shown = isMissing ? undefined : issue;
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
      className={`sticky ${isLost ? 'top-18' : 'top-3.5'} flex h-full max-h-[calc(100dvh-8.5rem)] min-h-80 flex-col overflow-hidden rounded-[28px] border border-line bg-card ${shown ? `bg-panel-glow bg-origin-border bg-no-repeat ${GLOWS[shown.status.color]}` : ''}`}
    >
      <div className="flex items-center justify-between gap-3 pt-4.5 pr-4.5 pl-6">
        <span className="truncate text-xs">{id}</span>
        <Link
          to="/projects/$prefix"
          params={{ prefix }}
          resetScroll={false}
          aria-label="Close issue"
          className="grid size-8.5 shrink-0 place-content-center rounded-full border border-line bg-page/55 outline-primary focus-visible:outline-2"
        >
          <Icon name="close" />
        </Link>
      </div>
      {isMissing ? (
        <div className="grid flex-1 place-content-center justify-items-center p-6 text-center">
          <h2 className="text-[27px]/[31px] font-medium tracking-[-0.02em]">This issue doesn’t exist</h2>
          <p className="mt-2.5 mb-5 text-muted">It may have been deleted, or the link may be wrong.</p>
          <Button look="main" onClick={onClose}>
            Back to the {view}
          </Button>
        </div>
      ) : (
        <>
          {shown && (
            <h2 className="px-6 pt-5 pb-5.5 text-[27px]/[31px] font-medium tracking-[-0.02em] wrap-anywhere">
              {shown.title}
            </h2>
          )}
          <div
            {...SCROLL_PROPS}
            role="group"
            aria-label="Details"
            className="min-h-0 flex-1 overflow-y-auto rounded-b-[28px] px-6 pb-6 -outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2"
          >
            {shown && <Properties issue={shown} />}
            {shown?.description && (
              <p className="text-[14.5px]/[1.55] font-medium wrap-anywhere whitespace-pre-wrap text-description">
                {shown.description}
              </p>
            )}
            {isLost && query.data === undefined && (
              <p className="text-muted">
                {shown ? 'The description' : 'This issue'} isn’t loaded yet. It appears here as soon as the server can be
                reached.
              </p>
            )}
            {!isLost && <LoadStatus query={query} loading="Loading the issue…" isLoadingHidden />}
            {!isLost && query.data === undefined && query.isFetching && <DescriptionPlaceholder />}
          </div>
        </>
      )}
    </section>
  );
}

function Properties({ issue: { status, priority, assignee } }: { issue: KnownIssue }) {
  return (
    <ul aria-label="Properties" className="mb-5 grid grid-cols-2 gap-x-2 gap-y-3 text-xs *:flex *:min-w-0 *:items-center *:gap-2.25">
      <li>
        <StatusDot color={status.color} />
        <span className="truncate">{status.name}</span>
      </li>
      <li>
        <PriorityIcon priority={priority} isNamed />
      </li>
      <li>
        {assignee && <Avatar account={assignee} size={22} />}
        <span className={assignee ? 'truncate' : 'text-muted'}>{assignee?.name ?? 'No assignee'}</span>
      </li>
    </ul>
  );
}

/** Gray shapes in the form of a text, if it takes a while to load. Screen readers skip them. */
const DescriptionPlaceholder = () => (
  <div aria-hidden="true" className="grid animate-appear-late gap-3 *:h-3 *:rounded-full *:bg-placeholder">
    <div className="w-full" />
    <div className="w-11/12" />
    <div className="w-2/3" />
  </div>
);
