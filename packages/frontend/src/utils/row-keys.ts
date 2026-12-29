import { useEffect, type RefObject } from 'react';

const STEPS: Partial<Record<string, 'up' | 'down'>> = { arrowdown: 'down', j: 'down', arrowup: 'up', k: 'up' };

const FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const MENUS_AND_WINDOWS = 'dialog[open], [role="dialog"], [role="menu"]';

/** What an element needs so that `useRowKeys` can move to it. */
export const ROW_PROPS = { 'data-row': true, tabIndex: -1 };

/**
 * Moves the focus between the rows inside an element with the arrow keys, J and K, wherever the focus is
 * on the page. The first or last row leaves the arrow keys to the browser, which scrolls the page.
 */
export function useRowKeys(listRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const step = STEPS[event.key.toLowerCase()];
      if (!step || !isFree(event)) return;
      const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
      const row = step === 'down' ? rows.find(isAfterFocus) : rows.findLast(isBeforeFocus);
      if (!row) return;
      event.preventDefault();
      // The browser would put a row in the middle of the window. This scrolls only as far as needed.
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [listRef]);
}

/** Whether a key isn't meant for something else, such as a field, a menu or a shortcut of the browser. */
function isFree(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  if (event.target instanceof Element && event.target.closest(FIELDS)) return false;
  return document.querySelector(MENUS_AND_WINDOWS) === null;
}

/** Where a row is, compared with the row or other element that has the focus. Without one, it comes after. */
function compareToFocus(row: HTMLElement): number {
  const focused = document.activeElement ?? document.body;
  return (focused.closest('[data-row]') ?? focused).compareDocumentPosition(row);
}
const isAfterFocus = (row: HTMLElement) => (compareToFocus(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
const isBeforeFocus = (row: HTMLElement) => (compareToFocus(row) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
