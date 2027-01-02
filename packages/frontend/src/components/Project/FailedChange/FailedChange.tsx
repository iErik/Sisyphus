import { useQueryClient } from '@tanstack/react-query';
import { createPortal } from 'react-dom';
import {
  dismissFailedIssueChange,
  retryFailedIssueChange,
  useFailedIssueChange,
} from '../../../utils/issue-changes.ts';
import { Button } from '../../Button/Button.tsx';
import { Icon } from '../../Icon/Icon.tsx';
import { useIssueMenu } from '../IssueMenu/IssueMenu.tsx';

/** The bottom-centre notice about a change the server refused, staying until it is closed or tried again. */
export function FailedChange({ prefix }: { prefix: string }) {
  const queryClient = useQueryClient();
  const notice = useFailedIssueChange(prefix);
  const { issueWindow } = useIssueMenu();
  if (!notice) return null;
  const content = (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-20 flex justify-center px-4">
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="pointer-events-auto flex w-fit max-w-full items-center gap-3 rounded-[22px] border border-line bg-toast py-2.5 pr-2.5 pl-4 shadow-toast"
      >
        <span className="shrink-0 text-danger">
          <Icon name="warning" />
        </span>
        <div className="min-w-0 max-w-[20.75rem]">
          <p className="truncate text-sm font-medium text-primary">{notice.title}</p>
          <p className="truncate text-xs text-muted">{notice.reason}</p>
        </div>
        <Button
          look="secondary"
          onClick={() => {
            void retryFailedIssueChange(queryClient, notice.prefix, notice.issueId);
          }}
        >
          Try again
        </Button>
        <button
          type="button"
          aria-label="Close"
          onClick={() => { dismissFailedIssueChange(queryClient, notice.prefix, notice.issueId); }}
          className="glass-round grid size-8.5 shrink-0 place-content-center rounded-full outline-primary focus-visible:outline-2"
        >
          <Icon name="close" />
        </button>
      </div>
    </div>
  );
  return issueWindow ? createPortal(content, issueWindow) : content;
}
