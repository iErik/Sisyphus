import { DropdownMenu } from 'radix-ui';
import { createPortal } from 'react-dom';
import { createContext, use, useEffect, useEffectEvent, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { useApi } from '../../../utils/api.ts';
import { issueBranchName } from '../../../utils/branch-name.ts';
import { copyValue } from '../../../utils/copy-text.ts';
import type { StatusWithIssues } from '../../../utils/issues.ts';
import { isFree } from '../../../utils/row-keys.ts';
import { Icon } from '../../Icon/Icon.tsx';
import { Toast, type ToastTone } from '../../Toast/Toast.tsx';

export type IssueTarget = { id: string; title: string };
type CopyKind = 'link' | 'id' | 'branch';
type Menu = { issue: IssueTarget; anchor: { x: number; y: number; align: 'start' | 'end' } };
type MenuValue = {
  openFromButton: (issue: IssueTarget, button: HTMLElement) => void;
  openAtPointer: (issue: IssueTarget, event: ReactMouseEvent<HTMLElement>) => void;
  isOpenFor: (id: string) => boolean;
};

const COPIED: Record<CopyKind, string> = { link: 'Link copied', id: 'ID copied', branch: 'Branch name copied' };
const COPY_NAMES: Record<CopyKind, string> = { link: 'link', id: 'ID', branch: 'branch name' };
const IssueMenuContext = createContext<MenuValue | undefined>(undefined);
/** Provides the issue menu, its copy actions and the short message to the project's page. */
export function IssueMenuProvider({
  prefix,
  issues,
  openIssue,
  children,
}: {
  prefix: string;
  issues: StatusWithIssues[];
  openIssue: IssueTarget | undefined;
  children: ReactNode;
}) {
  const api = useApi();
  const [menu, setMenu] = useState<Menu>();
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone }>();
  const restoreRef = useRef<HTMLElement | null>(null);
  const lastToastRef = useRef(0);
  const byId = new Map<string, IssueTarget>();
  for (const status of issues) for (const issue of status.issues.issues) byId.set(issue.id, issue);
  if (openIssue) byId.set(openIssue.id, openIssue);
  const showToast = (message: string, tone: ToastTone = 'success') => {
    lastToastRef.current += 1;
    setToast({ id: lastToastRef.current, message, tone });
  };
  const copy = async (issue: IssueTarget, kind: CopyKind) => {
    const text =
      kind === 'link'
        ? new URL(`/projects/${prefix.toUpperCase()}/issue/${issue.id}`, api.address).toString()
        : kind === 'id'
          ? issue.id
          : issueBranchName(issue.id, issue.title);
    if (await copyValue(text)) showToast(COPIED[kind]);
    else showToast(`Couldn’t copy the ${COPY_NAMES[kind]}. Your browser didn’t allow it.`, 'error');
  };
  const focusedNow = () => {
    const active = document.activeElement;
    return active instanceof HTMLElement && active !== document.body ? active : null;
  };
  const openFromButton = (issue: IssueTarget, button: HTMLElement) => {
    const rect = button.getBoundingClientRect();
    restoreRef.current = button;
    setMenu({ issue, anchor: { x: rect.right, y: rect.bottom, align: 'end' } });
  };
  const openAtPointer = (issue: IssueTarget, event: ReactMouseEvent<HTMLElement>) => {
    if (event.button !== 2) return;
    event.preventDefault();
    restoreRef.current = focusedNow() ?? event.currentTarget;
    setMenu({ issue, anchor: { x: event.clientX, y: event.clientY, align: 'start' } });
  };
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.repeat || !isFree(event, { allowIssueWindow: true })) return;
    const focused =
      document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>('[data-row]') : null;
    const issue = focused ? byId.get(focused.id) : openIssue;
    if (!issue) return;
    const key = event.key.toLowerCase();
    if (key === '.') {
      event.preventDefault();
      if (focused) {
        const rect = focused.getBoundingClientRect();
        restoreRef.current = focused;
        setMenu({ issue, anchor: { x: rect.left, y: rect.bottom, align: 'start' } });
      } else {
        const scope: ParentNode = document.querySelector('dialog[open][data-issue-window]') ?? document;
        const button = scope.querySelector<HTMLElement>('[data-issue-more]');
        restoreRef.current = focusedNow() ?? button;
        const rect = button?.getBoundingClientRect();
        setMenu({ issue, anchor: { x: rect?.right ?? window.innerWidth - 16, y: rect?.bottom ?? 64, align: 'end' } });
      }
      return;
    }
    const kind = key === 'u' ? 'link' : key === 'i' ? 'id' : key === 'b' ? 'branch' : undefined;
    if (!kind) return;
    event.preventDefault();
    void copy(issue, kind);
  });

  useEffect(() => {
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const dialog = document.querySelector<HTMLElement>('dialog[open][data-issue-window]');
  const toastNode = toast && (
    <Toast key={toast.id} message={toast.message} tone={toast.tone} onDone={() => { setToast(undefined); }} />
  );
  const value: MenuValue = { openFromButton, openAtPointer, isOpenFor: (id) => menu?.issue.id === id };

  return (
    <IssueMenuContext value={value}>
      {children}
      <DropdownMenu.Root modal={false} open={menu !== undefined} onOpenChange={(isOpen) => { if (!isOpen) setMenu(undefined); }}>
        {menu && (
          <DropdownMenu.Trigger
            aria-label={`Actions for ${menu.issue.id}`}
            tabIndex={-1}
            style={{ position: 'fixed', left: menu.anchor.x, top: menu.anchor.y, width: 0, height: 0, padding: 0, border: 0, opacity: 0, pointerEvents: 'none' }}
          />
        )}
        {menu && (
          <DropdownMenu.Portal container={dialog ?? document.querySelector<HTMLElement>('main') ?? document.body}>
            <DropdownMenu.Content
              side="bottom"
              align={menu.anchor.align}
              sideOffset={4}
              collisionPadding={8}
              aria-label={`Actions for ${menu.issue.id}`}
              onCloseAutoFocus={(event) => { event.preventDefault(); if (restoreRef.current?.isConnected) restoreRef.current.focus(); }}
              className="z-10 grid w-66 gap-0.5 rounded-[24px] glass-menu p-2 outline-none"
            >
              <IssueMenuItem icon="link" label="Copy link" shortcut="U" onSelect={() => void copy(menu.issue, 'link')} />
              <IssueMenuItem icon="hash" label="Copy ID" shortcut="I" onSelect={() => void copy(menu.issue, 'id')} />
              <IssueMenuItem icon="branch" label="Copy branch name" shortcut="B" onSelect={() => void copy(menu.issue, 'branch')} />
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        )}
      </DropdownMenu.Root>
      {dialog && toastNode ? createPortal(toastNode, dialog) : toastNode}
    </IssueMenuContext>
  );
}

/** The menu and copy actions of the project's page. */
export function useIssueMenu() {
  const context = use(IssueMenuContext);
  if (!context) throw new Error('useIssueMenu needs an IssueMenuProvider around it');
  return context;
}

/** The “···” button of the panel and the large window. */
export function IssueMoreButton({ issue }: { issue: IssueTarget }) {
  const { openFromButton, isOpenFor } = useIssueMenu();
  return (
    <button
      type="button"
      aria-label={`Actions for ${issue.id}`}
      aria-haspopup="menu"
      aria-expanded={isOpenFor(issue.id)}
      data-issue-more
      onClick={(event) => { openFromButton(issue, event.currentTarget); }}
      className="glass-round grid size-8.5 shrink-0 place-content-center rounded-full outline-primary focus-visible:outline-2"
    >
      <Icon name="more" />
    </button>
  );
}

function IssueMenuItem({
  icon,
  label,
  shortcut,
  onSelect,
}: {
  icon: 'link' | 'hash' | 'branch';
  label: string;
  shortcut: string;
  onSelect: () => void;
}) {
  return (
    <DropdownMenu.Item
      className="flex h-9.5 w-full items-center gap-2.5 rounded-[14px] pr-3 pl-2.5 text-left outline-none data-highlighted:bg-menu-highlight"
      onSelect={onSelect}
    >
      <span className="grid size-5 shrink-0 place-content-center"><Icon name={icon} /></span>
      <span className="min-w-0 flex-1 text-sm">{label}</span>
      <span className="shrink-0 text-xs text-muted">{shortcut}</span>
    </DropdownMenu.Item>
  );
}
