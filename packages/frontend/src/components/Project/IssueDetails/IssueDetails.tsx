import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import { RequestError, useApi } from '../../../utils/api.ts';
import { useDescriptionBaseline, useDescriptionDraft, useDescriptionDrafts } from '../../../utils/description-drafts.ts';
import { changeIssueDescription, type KnownIssue } from '../../../utils/issue.ts';
import { isFree } from '../../../utils/row-keys.ts';
import { Avatar } from '../../Avatar/Avatar.tsx';
import { Button } from '../../Button/Button.tsx';
import { Icon } from '../../Icon/Icon.tsx';
import { LoadStatus } from '../../LoadStatus/LoadStatus.tsx';
import { DescriptionEditor } from '../DescriptionEditor/DescriptionEditor.tsx';
import { Markdown } from '../Markdown/Markdown.tsx';
import { PriorityIcon } from '../PriorityIcon/PriorityIcon.tsx';
import { StatusDot } from '../StatusDot/StatusDot.tsx';

interface IssuePartProps {
  id: string;
  issue: KnownIssue | undefined;
  query: UseQueryResult;
  isLost: boolean;
  isArchived?: boolean;
  /** Whether this surface is the one showing the editor, such as the panel behind the large window. */
  isActive?: boolean;
  /** Where the focus goes after closing the editor when the Edit/Add trigger is not shown. */
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  onUnreachable?: () => void;
}

/** The description of an issue, with its loading, failed, unreachable and editing states. */
export function IssueDescription({
  id,
  issue,
  query,
  isLost,
  isArchived = false,
  isActive = true,
  fallbackFocusRef,
  onUnreachable,
}: IssuePartProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const drafts = useDescriptionDrafts();
  const draft = useDescriptionDraft(id);
  const storedBaseline = useDescriptionBaseline(id);
  const [isEditing, setIsEditing] = useState(() => drafts.get(id) !== undefined);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const refocusTriggerRef = useRef(false);
  const hasDescription = issue !== undefined && typeof issue.description === 'string';
  const canStart = isActive
    && !isArchived
    && !isLost
    && issue !== undefined
    && typeof issue.description === 'string'
    && typeof issue.descriptionVersion === 'number';
  const serverText = issue?.description;
  const serverVersion = typeof issue?.descriptionVersion === 'number' ? issue.descriptionVersion : undefined;
  const baseline = draft !== undefined && serverText !== undefined && serverVersion !== undefined && draft.text === serverText
    ? { text: serverText, version: serverVersion }
    : storedBaseline ?? (draft !== undefined ? { text: issue?.description ?? '', version: draft.descriptionVersion } : undefined);
  const savedText = baseline?.text ?? issue?.description ?? '';
  const initialText = draft?.text ?? savedText;
  const showEditor = isActive && !isArchived && isEditing && baseline !== undefined;

  const startEdit = () => {
    if (!isActive || isArchived || isLost) return;
    if (issue === undefined || typeof issue.description !== 'string' || typeof issue.descriptionVersion !== 'number') return;
    drafts.setBaseline(id, { text: issue.description, version: issue.descriptionVersion });
    setIsEditing(true);
  };
  const remember = (text: string) => {
    if (baseline === undefined) return;
    if (text === baseline.text) drafts.delete(id);
    else drafts.set(id, { text, descriptionVersion: baseline.version });
  };
  const save = async (text: string) => {
    const version = baseline?.version;
    if (version === undefined) throw new Error('The description can’t be saved yet.');
    try {
      await changeIssueDescription(api, queryClient, id, text, version);
    } catch (error) {
      if (error instanceof RequestError && error.failure === 'unreachable') onUnreachable?.();
      throw error;
    }
    drafts.delete(id);
    drafts.deleteBaseline(id);
    refocusTriggerRef.current = true;
    setIsEditing(false);
  };
  const close = () => {
    drafts.deleteBaseline(id);
    refocusTriggerRef.current = true;
    setIsEditing(false);
  };
  const cancel = () => {
    drafts.delete(id);
    drafts.deleteBaseline(id);
    refocusTriggerRef.current = true;
    setIsEditing(false);
  };
  const hasUnsavedText = draft !== undefined && draft.text !== savedText;
  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !showEditor || !isFree(event, { allowIssueWindow: true })) return;
    event.preventDefault();
    event.stopPropagation();
    if (!hasUnsavedText) close();
  });
  useEffect(() => {
    if (!showEditor) return;
    document.addEventListener('keydown', onEscape, true);
    return () => {
      document.removeEventListener('keydown', onEscape, true);
    };
  }, [showEditor]);
  useEffect(() => {
    if (draft === undefined || serverText === undefined || serverVersion === undefined || draft.text !== serverText) return;
    drafts.setBaseline(id, { text: serverText, version: serverVersion });
    drafts.delete(id);
  }, [draft, drafts, id, serverText, serverVersion]);
  useEffect(() => {
    if (showEditor || !refocusTriggerRef.current) return;
    (triggerRef.current ?? fallbackFocusRef?.current)?.focus();
    // The saved issue arrives from the query cache a moment later, which can swap Edit and Add.
    const timer = window.setTimeout(() => {
      refocusTriggerRef.current = false;
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  });

  return (
    <>
      {showEditor ? (
        <DescriptionEditor
          initialText={initialText}
          savedText={savedText}
          isDisabled={isLost || isArchived}
          onChange={remember}
          onSave={save}
          onClose={close}
          onCancel={cancel}
        />
      ) : (
        <>
          {hasDescription && (
            <div className="group/description">
              {issue.description ? (
                <>
                  {canStart && (
                    <div className="mb-1.5 flex h-8 justify-end">
                      <button
                        ref={triggerRef}
                        type="button"
                        onClick={startEdit}
                        className="glass pointer-events-none inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs opacity-0 transition-opacity outline-primary group-hover/description:pointer-events-auto group-hover/description:opacity-100 group-focus-within/description:pointer-events-auto group-focus-within/description:opacity-100 focus-visible:outline-2"
                      >
                        <Icon name="edit" />
                        Edit description
                      </button>
                    </div>
                  )}
                  <Markdown text={issue.description} placeholder={<DescriptionPlaceholder />} />
                </>
              ) : canStart ? (
                <button
                  ref={triggerRef}
                  type="button"
                  onClick={startEdit}
                  className="inline-flex w-fit items-center gap-1.5 rounded-full py-1 text-sm text-muted outline-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <Icon name="edit" />
                  Add a description
                </button>
              ) : null}
            </div>
          )}
          {isLost && query.data === undefined && (
            <p className="text-muted">
              {issue ? 'The description' : 'This issue'} isn’t loaded yet. It appears here as soon as the server can be reached.
            </p>
          )}
          {!isLost && <LoadStatus query={query} loading="Loading the issue…" isLoadingHidden />}
          {!isLost && query.data === undefined && query.isFetching && <DescriptionPlaceholder />}
        </>
      )}
    </>
  );
}

interface IssuePropertiesProps {
  issue: KnownIssue;
  /** The panel shows them as a row, and the large window as a sidebar with labels. */
  layout?: 'panel' | 'window';
}

/** The status, priority and assignee of an issue, which are plain text until their pickers exist. */
export function IssueProperties({ issue: { status, priority, assignee }, layout = 'panel' }: IssuePropertiesProps) {
  const statusValue = (
    <>
      <StatusDot color={status.color} />
      <span className="truncate">{status.name}</span>
    </>
  );
  const priorityValue = <PriorityIcon priority={priority} isNamed />;
  const assigneeValue = (
    <>
      {assignee && <Avatar account={assignee} size={22} />}
      <span className={assignee ? 'truncate' : 'text-muted'}>{assignee?.name ?? 'No assignee'}</span>
    </>
  );
  if (layout === 'window') {
    return (
      <dl aria-label="Properties" className="grid gap-5 text-xs">
        <div>
          <dt className="mb-2 text-muted">Status</dt>
          <dd className="flex min-w-0 items-center gap-2.25">{statusValue}</dd>
        </div>
        <div>
          <dt className="mb-2 text-muted">Priority</dt>
          <dd className="flex min-w-0 items-center gap-2.25">{priorityValue}</dd>
        </div>
        <div>
          <dt className="mb-2 text-muted">Assignee</dt>
          <dd className="flex min-w-0 items-center gap-2.25">{assigneeValue}</dd>
        </div>
      </dl>
    );
  }
  return (
    <ul aria-label="Properties" className="mb-5 grid grid-cols-2 gap-x-2 gap-y-3 text-xs *:flex *:min-w-0 *:items-center *:gap-2.25">
      <li>{statusValue}</li>
      <li>{priorityValue}</li>
      <li>{assigneeValue}</li>
    </ul>
  );
}

/** What the panel and the large window show for an issue that doesn't exist. */
export function MissingIssue({ viewName, onBack }: { viewName: string; onBack: () => void }) {
  return (
    <div className="grid flex-1 place-content-center justify-items-center p-6 text-center">
      <h2 className="text-[27px]/[31px] font-medium tracking-[-0.02em]">This issue doesn’t exist</h2>
      <p className="mt-2.5 mb-5 text-muted">It may have been deleted, or the link may be wrong.</p>
      <Button look="main" onClick={onBack}>
        Back to the {viewName}
      </Button>
    </div>
  );
}

/** Gray shapes in the form of a text, if it takes a while to load. Screen readers skip them. */
export function DescriptionPlaceholder() {
  return (
    <div aria-hidden="true" className="grid animate-appear-late gap-3 *:h-3 *:rounded-full *:bg-placeholder">
      <div className="w-full" />
      <div className="w-11/12" />
      <div className="w-2/3" />
    </div>
  );
}
