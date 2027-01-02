import type { UseQueryResult } from '@tanstack/react-query';
import { useLayoutEffect, useRef } from 'react';
import { RequestError } from '../../../utils/api.ts';
import type { KnownIssue } from '../../../utils/issue.ts';
import { ISSUE_WINDOW_PROPS, SCROLL_PROPS } from '../../../utils/row-keys.ts';
import { GLOWS } from '../../../utils/status-glows.ts';
import { Icon } from '../../Icon/Icon.tsx';
import { ConnectionStrip } from '../ConnectionStrip/ConnectionStrip.tsx';
import { IssueDescription, IssueProperties, MissingIssue } from '../IssueDetails/IssueDetails.tsx';
import { IssueMoreButton, useIssueMenu } from '../IssueMenu/IssueMenu.tsx';

interface LargeWindowProps {
  id: string;
  /** What is known already, which can be more than `query` has. */
  issue: KnownIssue | undefined;
  query: UseQueryResult;
  /** Whether the server can't be reached, which the page says inside the window. */
  isLost: boolean;
  isTrying: boolean;
  onTryAgain: () => void;
  isArchived: boolean;
  /** What it's over, such as “list”. */
  viewName: string;
  previousId: string | undefined;
  nextId: string | undefined;
  onPrevious: () => void;
  onNext: () => void;
  /** Goes back to the panel, adding no step to the browser's history. */
  onCollapse: () => void;
  onClose: () => void;
  onUnreachable: () => void;
}

/**
 * One issue, expanded over the dimmed view. It's the browser's own dialog, like a small window,
 * so the focus stays inside it and the page behind can't be used until it closes.
 */
export function LargeWindow({
  id,
  issue,
  query,
  isLost,
  isTrying,
  onTryAgain,
  isArchived,
  viewName,
  previousId,
  nextId,
  onPrevious,
  onNext,
  onCollapse,
  onClose,
  onUnreachable,
}: LargeWindowProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const detailsRef = useRef<HTMLDivElement>(null);
  const { setIssueWindow } = useIssueMenu();
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    if (dialog) setIssueWindow(dialog);
    return () => {
      dialog?.close();
      setIssueWindow(null);
    };
  }, [setIssueWindow]);
  const isMissing = query.error instanceof RequestError && query.error.code === 'NOT_FOUND';
  const shown = isMissing ? undefined : issue;
  const announcement = isMissing
    ? `Issue ${id} doesn’t exist`
    : shown
      ? `Issue ${id}: ${shown.title}`
      : `Issue ${id}`;
  return (
    <dialog
      ref={dialogRef}
      aria-label={`Issue ${id}`}
      {...ISSUE_WINDOW_PROPS}
      data-status={shown ? 'true' : undefined}
      onCancel={(event) => {
        // Escape goes back to the panel, rather than closing the browser's dialog by itself.
        event.preventDefault();
        onCollapse();
      }}
      className={`large-window m-auto h-[min(51.75rem,calc(100dvh-2rem))] w-[min(72.5rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-[32px] p-0 text-primary backdrop:bg-page/72 ${shown ? GLOWS[shown.status.color] : ''}`}
    >
      <div className="flex h-full min-h-0 flex-col">
        <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement}
        </p>
        <header className="shrink-0 px-12 pt-6 pb-4">
          <div className="flex items-center justify-between gap-3">
            <span className="truncate font-count text-[28px]/9">{id}</span>
            <div className="flex items-center gap-1.5">
              <WindowButton label="Previous issue" icon="back" onClick={onPrevious} disabled={!previousId} />
              <WindowButton label="Next issue" icon="next" onClick={onNext} disabled={!nextId} />
              {shown && <IssueMoreButton issue={shown} />}
              <WindowButton label="Back to panel" icon="collapse" onClick={onCollapse} />
              <WindowButton label="Close issue" icon="close" onClick={onClose} />
            </div>
          </div>
          {shown && (
            <h2 className="mt-2 text-[36px]/[44px] font-medium tracking-[-0.02em] wrap-anywhere">{shown.title}</h2>
          )}
        </header>
        {isLost && (
          <div className="shrink-0 px-12 pb-3">
            <ConnectionStrip isTrying={isTrying} onTry={onTryAgain} />
          </div>
        )}
        {isMissing ? (
          <MissingIssue viewName={viewName} onBack={onClose} />
        ) : (
          <div
            key={id}
            ref={detailsRef}
            {...SCROLL_PROPS}
            role="group"
            aria-label="Details"
            className="min-h-0 flex-1 overflow-y-auto px-12 pb-10 -outline-offset-2 outline-primary scrollbar-quiet focus-visible:outline-2"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_17.5rem] gap-12">
              <div className="min-w-0">
                <IssueDescription
                  id={id}
                  issue={shown}
                  query={query}
                  isLost={isLost}
                  isArchived={isArchived}
                  fallbackFocusRef={detailsRef}
                  onUnreachable={onUnreachable}
                />
              </div>
              {shown && (
                <aside className="min-w-0">
                  <IssueProperties issue={shown} layout="window" />
                </aside>
              )}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

interface WindowButtonProps {
  label: string;
  icon: 'back' | 'next' | 'collapse' | 'close';
  onClick: () => void;
  disabled?: boolean;
}

function WindowButton({ label, icon, onClick, disabled = false }: WindowButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="glass-round grid size-8.5 shrink-0 place-content-center rounded-full outline-primary focus-visible:outline-2 disabled:text-disabled"
    >
      <Icon name={icon} />
    </button>
  );
}
