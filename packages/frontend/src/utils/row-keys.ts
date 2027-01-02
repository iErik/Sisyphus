import { useEffect, useEffectEvent, useState, type FocusEvent, type RefObject } from 'react';

type Step = 'up' | 'down' | 'left' | 'right';
const STEPS: Partial<Record<string, Step>> = {
  arrowdown: 'down',
  j: 'down',
  arrowup: 'up',
  k: 'up',
  arrowleft: 'left',
  arrowright: 'right',
};

const FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="toolbar"]';
const DIALOGS_AND_MENUS = '[role="dialog"], [role="menu"]';
const MENUS_AND_WINDOWS = `dialog[open], ${DIALOGS_AND_MENUS}`;

/** What an element needs so that `useRowKeys` can move to it. */
export const ROW_PROPS = { 'data-row': true, tabIndex: -1 };

/** For an element with rows of its own next to others. Up and down stay in it, left and right leave it. */
export const COLUMN_PROPS = { 'data-column': true };

/** For the large window of an issue, which doesn't block the issue keys. */
export const ISSUE_WINDOW_PROPS = { 'data-issue-window': true };

/** For an element that scrolls with the arrow keys while it has the focus. */
export const SCROLL_PROPS = { 'data-scrolls': true, tabIndex: 0 };

/** The browser would put a row in the middle of the window. This scrolls only as far as needed. */
export function focusRow(row: HTMLElement): void {
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: 'nearest' });
}

/**
 * For `onFocus`. The browser doesn't scroll to something that's partly in view already, so its outline could be
 * cut off. Not after a click, because it would move away before the mouse button is up.
 */
export function showFocused({ target }: FocusEvent<HTMLElement>): void {
  if (target.matches(':focus-visible')) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/**
 * Moves the focus between the rows inside an element with the arrow keys, J and K, wherever the focus is
 * on the page. From outside of them, it starts at the open row, or at the first. If the open one has no
 * neighbor in that direction, it gets the focus itself, so that the keys always lead in. The first or last row
 * leaves the arrow keys to the browser, which scrolls the page. Left and right only work inside a column.
 * A row marked with `data-more-after` loads more of its status on the way down instead.
 */
export function useRowKeys(
  listRef: RefObject<HTMLElement | null>,
  onMore?: (statusId: string, row: Element) => void,
): void {
  const askForMore = useEffectEvent((statusId: string, row: Element) => {
    onMore?.(statusId, row);
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const step = STEPS[event.key.toLowerCase()];
      if (!step || !isFree(event)) return;
      const focused = document.activeElement ?? document.body;
      if (event.key.startsWith('Arrow') && focused.closest('[data-scrolls]')) return;
      const list = listRef.current;
      if (!list) return;
      const from = list.contains(focused) ? (focused.closest('[data-row]') ?? focused) : undefined;
      if (step === 'down' && from) {
        const statusId = from.getAttribute('data-more-after');
        if (statusId) {
          event.preventDefault();
          askForMore(statusId, from);
          return;
        }
      }
      const row = step === 'left' || step === 'right' ? findBeside(list, from, step) : findNext(list, from, step);
      if (!row) return;
      event.preventDefault();
      focusRow(row);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [listRef]);
}

const rowsIn = (element: Element) => [...element.querySelectorAll<HTMLElement>('[data-row]')];

/** The row above or below an element, or the one to start at. In a column, it stays there. */
function findNext(list: Element, from: Element | undefined, step: 'up' | 'down'): HTMLElement | undefined {
  const open = rowsIn(list).find((row) => row.ariaCurrent);
  const start = from ?? open ?? document.body;
  const side = step === 'down' ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
  const rows = rowsIn(start.closest('[data-column]') ?? list);
  const next = rows.filter((row) => start.compareDocumentPosition(row) & side).at(step === 'down' ? 0 : -1);
  return next ?? (from ? undefined : open);
}

/** The row at about the same height on the screen, in the nearest column that has any. */
function findBeside(list: Element, from: Element | undefined, step: 'left' | 'right'): HTMLElement | undefined {
  const columns = [...list.querySelectorAll('[data-column]')];
  const here = columns.findIndex((column) => from && column.contains(from));
  if (!from || here === -1) return undefined;
  const others = step === 'left' ? columns.slice(0, here).reverse() : columns.slice(here + 1);
  const rows = others.map(rowsIn).find(({ length }) => length > 0) ?? [];
  const middle = middleOf(from);
  return rows.sort((one, other) => Math.abs(middleOf(one) - middle) - Math.abs(middleOf(other) - middle))[0];
}

function middleOf(element: Element): number {
  const { top, height } = element.getBoundingClientRect();
  return top + height / 2;
}

/**
 * The only row that Tab moves the focus to, so that nobody has to go through all of them: the last one
 * with the focus, the open one, or the first. `onFocus` belongs on an element around the rows.
 */
export function useTabStop(shown: string[], openId: string | undefined) {
  const [lastFocused, setLastFocused] = useState<string>();
  return {
    tabStop: [lastFocused, openId].find((id) => id !== undefined && shown.includes(id)) ?? shown[0],
    onFocus: ({ target }: FocusEvent) => {
      if (target.matches('[data-row]')) setLastFocused(target.id);
    },
  };
}

/**
 * Whether a key isn't meant for something else, such as a field, the formatting toolbar, a menu or a shortcut of the browser.
 * With `allowIssueWindow`, the large window of an issue doesn't count as a window that blocks keys.
 */
export function isFree(event: KeyboardEvent, { allowIssueWindow = false } = {}): boolean {
  if (event.defaultPrevented || event.isComposing) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  if (event.target instanceof Element && event.target.closest(FIELDS)) return false;
  const blocked = allowIssueWindow
    ? `dialog[open]:not([data-issue-window]), ${DIALOGS_AND_MENUS}`
    : MENUS_AND_WINDOWS;
  return document.querySelector(blocked) === null;
}
