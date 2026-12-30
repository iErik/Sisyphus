import { useEffect, type RefObject } from 'react';

const STEPS: Partial<Record<string, 'up' | 'down'>> = { arrowdown: 'down', j: 'down', arrowup: 'up', k: 'up' };

const FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const MENUS_AND_WINDOWS = 'dialog[open], [role="dialog"], [role="menu"]';

/** What an element needs so that `useRowKeys` can move to it. */
export const ROW_PROPS = { 'data-row': true, tabIndex: -1 };

/** For an element that scrolls with the arrow keys while it has the focus. */
export const SCROLL_PROPS = { 'data-scrolls': true, tabIndex: 0 };

/** The browser would put a row in the middle of the window. This scrolls only as far as needed. */
export function focusRow(row: HTMLElement): void {
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: 'nearest' });
}

/**
 * Moves the focus between the rows inside an element with the arrow keys, J and K, wherever the focus is
 * on the page. From outside of them, it starts at the open row, or at the first. The first or last row
 * leaves the arrow keys to the browser, which scrolls the page.
 */
export function useRowKeys(listRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const step = STEPS[event.key.toLowerCase()];
      if (!step || !isFree(event)) return;
      const focused = document.activeElement ?? document.body;
      if (event.key.startsWith('Arrow') && focused.closest('[data-scrolls]')) return;
      const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
      const outside = rows.find((row) => row.ariaCurrent) ?? document.body;
      const start = focused.closest('[data-row]') ?? (listRef.current?.contains(focused) ? focused : outside);
      const side = step === 'down' ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
      const row = rows.filter((one) => start.compareDocumentPosition(one) & side).at(step === 'down' ? 0 : -1);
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

/** Whether a key isn't meant for something else, such as a field, a menu or a shortcut of the browser. */
export function isFree(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  if (event.target instanceof Element && event.target.closest(FIELDS)) return false;
  return document.querySelector(MENUS_AND_WINDOWS) === null;
}
