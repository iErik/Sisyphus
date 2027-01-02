import { DropdownMenu } from 'radix-ui';
import { createPortal, flushSync } from 'react-dom';
import { createContext, use, useEffect, useEffectEvent, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { useApi } from '../../../utils/api.ts';
import { issueBranchName } from '../../../utils/branch-name.ts';
import { copyText } from '../../../utils/copy-text.ts';
import type { KnownIssue } from '../../../utils/issue.ts';
import type { StatusWithIssues } from '../../../utils/issues.ts';
import { isFree } from '../../../utils/row-keys.ts';
import { Icon } from '../../Icon/Icon.tsx';
import { DeleteIssueWindow } from '../DeleteIssueWindow/DeleteIssueWindow.tsx';
import { Toast, type ToastTone } from '../Toast/Toast.tsx';

export type IssueTarget = { id: string; title: string; canDelete: boolean };
type Menu = { issue: IssueTarget; anchor: { x: number; y: number; align: 'start' | 'end' } };
type IssueMeta = { issue: IssueTarget; statusId: string; isOpen: boolean };
type DeleteTarget = IssueMeta & { focusTarget: string | undefined };
type MenuValue = { openFromButton: (issue: IssueTarget, button: HTMLElement) => void; openAtPointer: (issue: IssueTarget, event: ReactMouseEvent<HTMLElement>) => void; isOpenFor: (id: string) => boolean; setIssueWindow: (window: HTMLElement | null) => void; issueWindow: HTMLElement | null };
type CopySource = { prefix: string; address: string };
const COPY_ACTIONS = [
  { kind: 'link', icon: 'link', key: 'u', label: 'Copy link', shortcut: 'U', noun: 'link', copied: 'Link copied', text: (issue: IssueTarget, { prefix, address }: CopySource) => new URL(`/projects/${prefix}/issue/${issue.id}`, address).toString() },
  { kind: 'id', icon: 'hash', key: 'i', label: 'Copy ID', shortcut: 'I', noun: 'ID', copied: 'ID copied', text: (issue: IssueTarget) => issue.id },
  { kind: 'branch', icon: 'branch', key: 'b', label: 'Copy branch name', shortcut: 'B', noun: 'branch name', copied: 'Branch name copied', text: (issue: IssueTarget) => issueBranchName(issue.id, issue.title) },
] as const;
type CopyAction = (typeof COPY_ACTIONS)[number];
const isOpenCategory = (category: StatusWithIssues['category']) => category === 'NOT_STARTED' || category === 'ACTIVE';
const IS_APPLE = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
const DELETE_SHORTCUT = IS_APPLE ? '⌫' : 'Backspace';
const IssueMenuContext = createContext<MenuValue | undefined>(undefined);

interface IssueMenuProviderProps {
  prefix: string;
  issues: StatusWithIssues[];
  openIssue: KnownIssue | undefined;
  /** Whether the server can't be reached, which disables deleting. */
  isLost: boolean;
  /** The issues of the current view in their order, for the focus after deleting one. */
  order: string[];
  onDeleted: (id: string, focusTarget: string | undefined) => void;
  children: ReactNode;
}

/** Provides the issue menu, its copy and delete actions, the confirmation and the short message to the project's page. */
export function IssueMenuProvider({ prefix, issues, openIssue, isLost, order, onDeleted, children }: IssueMenuProviderProps) {
  const api = useApi();
  const [menu, setMenu] = useState<Menu>();
  const [issueWindow, setIssueWindow] = useState<HTMLElement | null>(null);
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone }>();
  const [deleting, setDeleting] = useState<DeleteTarget>();
  const restoreRef = useRef<HTMLElement | null>(null);
  const interactedOutsideRef = useRef(false);
  const skipMenuFocusRef = useRef(false);
  const lastToastRef = useRef(0);
  const hadWindowRef = useRef<HTMLElement | null>(null);
  const byId = new Map<string, IssueMeta>();
  for (const status of issues) {
    for (const issue of status.issues.issues) {
      byId.set(issue.id, { issue, statusId: status.id, isOpen: isOpenCategory(status.category) });
    }
  }
  if (openIssue) byId.set(openIssue.id, { issue: openIssue, statusId: openIssue.status.id, isOpen: isOpenCategory(openIssue.status.category) });
  useEffect(() => {
    if (hadWindowRef.current && !issueWindow) setMenu(undefined);
    hadWindowRef.current = issueWindow;
  }, [issueWindow]);
  const showToast = (message: string, tone: ToastTone = 'success') => {
    lastToastRef.current += 1;
    setToast({ id: lastToastRef.current, message, tone });
  };
  const copy = async (issue: IssueTarget, action: CopyAction) => {
    const text = action.text(issue, { prefix: prefix.toUpperCase(), address: api.address });
    if (await copyText(text)) showToast(action.copied);
    else showToast(`Couldn’t copy the ${action.noun}. Your browser didn’t allow it.`, 'error');
  };
  const focusedNow = () => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);
  const openFromButton = (issue: IssueTarget, button: HTMLElement) => {
    if (menu?.issue.id === issue.id) { setMenu(undefined); return; }
    const rect = button.getBoundingClientRect();
    restoreRef.current = button;
    setMenu({ issue, anchor: { x: rect.right, y: rect.bottom, align: 'end' } });
  };
  const openAtPointer = (issue: IssueTarget, event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const atPointer = event.clientX !== 0 || event.clientY !== 0;
    restoreRef.current = focusedNow() ?? event.currentTarget;
    setMenu({ issue, anchor: atPointer ? { x: event.clientX, y: event.clientY, align: 'start' } : { x: rect.left, y: rect.bottom, align: 'start' } });
  };
  const openDelete = (issue: IssueTarget, restore: HTMLElement | null) => {
    const meta = byId.get(issue.id);
    if (!meta || !issue.canDelete || isLost) return;
    const index = order.indexOf(issue.id);
    const focusTarget = index === -1 ? undefined : (order[index + 1] ?? order[index - 1]);
    restoreRef.current = restore;
    if (menu) skipMenuFocusRef.current = true;
    setMenu(undefined);
    setDeleting({ ...meta, issue, focusTarget });
  };
  const closeDelete = () => {
    flushSync(() => {
      setDeleting(undefined);
    });
    const restore = restoreRef.current;
    if (restore?.isConnected) restore.focus();
  };
  const finishDelete = () => {
    const target = deleting;
    if (!target) return;
    setDeleting(undefined);
    restoreRef.current = null;
    showToast(`${target.issue.id} was deleted`);
    onDeleted(target.issue.id, target.focusTarget);
  };
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.repeat || !isFree(event, { allowIssueWindow: true })) return;
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>('[data-row]') : null;
    const issue = (focused ? byId.get(focused.id) : openIssue ? byId.get(openIssue.id) : undefined)?.issue;
    if (!issue) return;
    const key = event.key.toLowerCase();
    if (key === 'backspace' || key === 'delete') {
      if (isLost || !issue.canDelete) return;
      event.preventDefault();
      const restore = focused ?? focusedNow() ?? (issueWindow ?? document).querySelector<HTMLElement>('[data-issue-more]');
      openDelete(issue, restore);
      return;
    }
    if (key === '.') {
      event.preventDefault();
      if (focused) {
        const rect = focused.getBoundingClientRect();
        restoreRef.current = focused;
        setMenu({ issue, anchor: { x: rect.left, y: rect.bottom, align: 'start' } });
      } else {
        const button = (issueWindow ?? document).querySelector<HTMLElement>('[data-issue-more]');
        restoreRef.current = focusedNow() ?? button;
        const rect = button?.getBoundingClientRect();
        setMenu({ issue, anchor: { x: rect?.right ?? window.innerWidth - 16, y: rect?.bottom ?? 64, align: 'end' } });
      }
      return;
    }
    const action = COPY_ACTIONS.find((one) => one.key === key);
    if (!action) return;
    event.preventDefault();
    void copy(issue, action);
  });
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('keydown', onKeyDown); };
  }, []);
  const message = toast?.message ?? '';
  const toastFor = (shown: string, tone: ToastTone | undefined) => (
    <Toast message={shown} sequence={toast?.id ?? 0} tone={tone} onDone={() => { setToast(undefined); }} />
  );
  const value: MenuValue = { openFromButton, openAtPointer, isOpenFor: (id) => menu?.issue.id === id, setIssueWindow, issueWindow };
  return (
    <IssueMenuContext value={value}>
      {children}
      <DropdownMenu.Root modal={false} open={menu !== undefined} onOpenChange={(isOpen) => { if (!isOpen) setMenu(undefined); }}>
        {menu && <DropdownMenu.Trigger aria-hidden="true" tabIndex={-1} className="pointer-events-none fixed size-0 border-0 p-0 opacity-0" style={{ left: menu.anchor.x, top: menu.anchor.y }} />}
        {menu && (
          <DropdownMenu.Portal container={issueWindow ?? document.querySelector<HTMLElement>('main') ?? document.body}>
            <DropdownMenu.Content
              side="bottom" align={menu.anchor.align} sideOffset={4} collisionPadding={8}
              aria-label={`Actions for ${menu.issue.id}`}
              onInteractOutside={(event) => {
                if (event.target instanceof Element && event.target.closest('[data-issue-more]')) { event.preventDefault(); return; }
                interactedOutsideRef.current = true;
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (!skipMenuFocusRef.current && !interactedOutsideRef.current && restoreRef.current?.isConnected) restoreRef.current.focus();
                skipMenuFocusRef.current = false;
                interactedOutsideRef.current = false;
              }}
              className="z-10 grid w-66 gap-0.5 rounded-[24px] glass-menu p-2 outline-none"
            >
              {COPY_ACTIONS.map((action) => (
                <IssueMenuItem key={action.kind} action={action} onSelect={() => void copy(menu.issue, action)} />
              ))}
              {menu.issue.canDelete && (
                <>
                  <DropdownMenu.Separator className="mx-2.5 my-0.5 h-px bg-line" />
                  <DropdownMenu.Item
                    disabled={isLost}
                    className={`flex h-9.5 w-full items-center gap-2.5 rounded-[14px] pr-3 pl-2.5 text-left outline-none data-highlighted:bg-menu-highlight ${isLost ? 'text-disabled' : 'text-danger'}`}
                    onSelect={() => { openDelete(menu.issue, restoreRef.current); }}
                  >
                    <span className="grid size-5 shrink-0 place-content-center"><Icon name="trash" /></span>
                    <span className="min-w-0 flex-1 text-sm">Delete issue</span>
                    <span className={`shrink-0 text-xs ${isLost ? 'text-disabled' : 'text-muted'}`}>{DELETE_SHORTCUT}</span>
                  </DropdownMenu.Item>
                </>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        )}
      </DropdownMenu.Root>
      {deleting && (
        <DeleteIssueWindow
          prefix={prefix}
          issue={deleting.issue}
          statusId={deleting.statusId}
          isOpenStatus={deleting.isOpen}
          onClose={closeDelete}
          onDeleted={finishDelete}
        />
      )}
      {toastFor(issueWindow ? '' : message, issueWindow ? undefined : toast?.tone)}
      {issueWindow && createPortal(toastFor(message, toast?.tone), issueWindow)}
    </IssueMenuContext>
  );
}

/** The menu, copy actions and delete action of the project's page. */
export function useIssueMenu() {
  const context = use(IssueMenuContext);
  if (!context) throw new Error('useIssueMenu needs an IssueMenuProvider around it');
  return context;
}

/** The “···” button of the panel and the large window. */
export function IssueMoreButton({ issue }: { issue: IssueTarget }) {
  const { openFromButton, isOpenFor } = useIssueMenu();
  return (
    <button type="button" aria-label={`Actions for ${issue.id}`} aria-haspopup="menu" aria-expanded={isOpenFor(issue.id)} data-issue-more onClick={(event) => { openFromButton(issue, event.currentTarget); }} className="glass-round grid size-8.5 shrink-0 place-content-center rounded-full outline-primary focus-visible:outline-2">
      <Icon name="more" />
    </button>
  );
}

function IssueMenuItem({ action: { icon, label, shortcut }, onSelect }: { action: CopyAction; onSelect: () => void }) {
  return (
    <DropdownMenu.Item className="flex h-9.5 w-full items-center gap-2.5 rounded-[14px] pr-3 pl-2.5 text-left outline-none data-highlighted:bg-menu-highlight" onSelect={onSelect}>
      <span className="grid size-5 shrink-0 place-content-center"><Icon name={icon} /></span>
      <span className="min-w-0 flex-1 text-sm">{label}</span>
      <span className="shrink-0 text-xs text-muted">{shortcut}</span>
    </DropdownMenu.Item>
  );
}
