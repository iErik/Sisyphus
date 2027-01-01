import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { RequestError, useApi } from '../../../utils/api.ts';
import { findListed, useIssue } from '../../../utils/issue.ts';
import { issuesQuery } from '../../../utils/issues.ts';
import { Tooltip } from '../../Tooltip/Tooltip.tsx';
import { StatusDot } from '../StatusDot/StatusDot.tsx';

interface IssueLinkProps {
  /** Such as SIS-12, in capitals. */
  id: string;
}

/** An inline link to an issue, with its title and status when someone points at it or focuses it. */
export function IssueLink({ id }: IssueLinkProps) {
  const [isOpen, setIsOpen] = useState(false);
  const prefix = id.slice(0, id.indexOf('-'));
  return (
    <Tooltip text={<IssuePreview prefix={prefix} id={id} isOpen={isOpen} />} look="card" onOpenChange={setIsOpen}>
      <Link
        to="/projects/$prefix/issue/$id"
        params={{ prefix, id }}
        resetScroll={false}
        className="inline-flex h-5 items-center gap-1.25 rounded-[6px] border border-issue-link-line bg-issue-link pr-1.75 pl-1.5 align-middle font-sans text-[12.5px]/4 font-medium whitespace-nowrap text-primary not-italic no-underline outline-offset-2 outline-primary hover:border-issue-link-line-hovered hover:bg-issue-link-hovered focus-visible:outline-2"
      >
        <IssueIcon />
        {id}
      </Link>
    </Tooltip>
  );
}

/** Loads the issue only while the tooltip is open, and shows what the list or board already knows first. */
function IssuePreview({ prefix, id, isOpen }: { prefix: string; id: string; isOpen: boolean }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const query = useIssue(prefix, isOpen ? id : '');
  const isMissing = query.error instanceof RequestError && query.error.code === 'NOT_FOUND';
  const listed = isOpen ? findListed(queryClient.getQueryData(issuesQuery(api, prefix).queryKey)?.statuses ?? [], id) : undefined;
  const shown = isMissing ? undefined : (query.data ?? listed);

  if (isMissing) {
    return (
      <span className="flex flex-col gap-1 text-left">
        <span className="text-[13px]/[18px] font-medium text-primary">This issue doesn’t exist</span>
        <span className="sr-only">. </span>
        <span className="text-[12px]/4 font-normal text-muted">It may have been deleted</span>
      </span>
    );
  }
  if (shown) {
    const isCanceled = shown.status.category === 'CANCELED';
    return (
      <span className="flex flex-col gap-1 text-left">
        <span className={`text-[13px]/[18px] font-medium ${isCanceled ? 'text-muted line-through' : 'text-primary'}`}>
          {shown.title}
        </span>
        <span className="sr-only">, </span>
        <span className="flex items-center gap-1.75 text-[12px]/4 font-normal text-muted">
          <StatusDot color={shown.status.color} />
          <span>{shown.status.name}</span>
        </span>
      </span>
    );
  }
  if (query.error) return <span className="text-[12px]/4 font-normal text-muted">Couldn’t load this issue</span>;
  return <span className="text-[12px]/4 font-normal text-muted">Loading…</span>;
}

const IssueIcon = () => (
  <svg
    aria-hidden="true"
    width="11"
    height="11"
    viewBox="0 0 11 11"
    className="size-2.75 shrink-0 text-muted"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.2"
  >
    <path d="M3 1.5H8C9.10457 1.5 10 2.39543 10 3.5V7.5C10 8.60457 9.10457 9.5 8 9.5H3C1.89543 9.5 1 8.60457 1 7.5V3.5C1 2.39543 1.89543 1.5 3 1.5Z" />
    <path d="M3.3 4.2H5.5M3.3 6.8H7.7" strokeLinecap="round" />
  </svg>
);
