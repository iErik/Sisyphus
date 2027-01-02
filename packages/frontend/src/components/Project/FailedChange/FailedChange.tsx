import { useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef } from 'react';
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
  const rootRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const shownIdRef = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!notice) {
      shownIdRef.current = undefined;
      return;
    }
    if (shownIdRef.current === notice.id) return;
    shownIdRef.current = notice.id;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement
      && active !== document.body
      && !active.closest('[role="alert"]')
      && !rootRef.current?.contains(active)
    ) {
      restoreRef.current = active;
    }
  }, [notice]);
  if (!notice) return null;
  const restoreFocus = () => {
    const target = restoreRef.current;
    restoreRef.current = null;
    if (target?.isConnected) {
      target.focus();
      return;
    }
    const scope = issueWindow
      ?? document.querySelector<HTMLElement>('dialog[open]')
      ?? document.querySelector<HTMLElement>('main')
      ?? document.body;
    const fallback = scope.querySelector<HTMLElement>('[data-issue-more]')
      ?? scope.querySelector<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')
      ?? scope.querySelector<HTMLElement>('h1');
    if (fallback) fallback.focus();
    else scope.focus();
  };
  const content = (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-20 flex justify-center px-4">
      <div
        key={notice.id}
        ref={rootRef}
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="pointer-events-auto flex w-fit max-w-full items-center gap-3 rounded-[22px] border border-line bg-toast py-2.5 pr-2.5 pl-4 shadow-toast"
      >
        <span className="shrink-0 text-danger">
          <Icon name="warning" />
        </span>
        <div className="min-w-0 max-w-[min(32rem,calc(100vw-10rem))]">
          <p className="text-sm font-medium text-primary wrap-anywhere">{notice.title}</p>
          <p className="text-xs text-muted wrap-anywhere">{notice.reason}</p>
        </div>
        <span className="shrink-0">
          <Button
            look="secondary"
            onClick={() => {
              void retryFailedIssueChange(queryClient, notice.prefix, notice.issueId);
              restoreFocus();
            }}
          >
            Try again
          </Button>
        </span>
        <button
          type="button"
          aria-label="Close"
          onClick={() => {
            dismissFailedIssueChange(queryClient, notice.prefix, notice.issueId);
            restoreFocus();
          }}
          className="glass-round grid size-8.5 shrink-0 place-content-center rounded-full outline-primary focus-visible:outline-2"
        >
          <Icon name="close" />
        </button>
      </div>
    </div>
  );
  return issueWindow ? createPortal(content, issueWindow) : content;
}
