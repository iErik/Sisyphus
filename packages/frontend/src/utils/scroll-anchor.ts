import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** The issue at the top of what someone is reading, and its distance from the scroller's top edge. */
export interface ScrollAnchor {
  id: string;
  offset: number;
}

const rowsIn = (scroller: HTMLElement) => [...scroller.querySelectorAll<HTMLElement>('[data-row]')];

/**
 * The first issue in view in a scroller, with its offset from the scroller's top edge. Rows are in
 * visual order, so binary search finds it with only a few rect reads.
 */
export function findAnchor(scroller: HTMLElement, rows: readonly HTMLElement[] = rowsIn(scroller)): ScrollAnchor | undefined {
  const box = scroller.getBoundingClientRect();
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const row = rows[middle];
    if (!row) break;
    if (row.getBoundingClientRect().bottom <= box.top) low = middle + 1;
    else high = middle;
  }
  const row = rows[low];
  if (!row) return undefined;
  const at = row.getBoundingClientRect();
  if (at.top >= box.bottom) return undefined;
  return { id: row.id, offset: at.top - box.top };
}

/**
 * Puts an issue back where it was, and returns the anchor to keep using. If it is gone, starts from
 * whatever is at the top now.
 */
export function restoreAnchor(
  scroller: HTMLElement,
  anchor: ScrollAnchor,
  rows: readonly HTMLElement[] = rowsIn(scroller),
): ScrollAnchor | undefined {
  const target = rows.find((row) => row.id === anchor.id);
  if (!target) return findAnchor(scroller, rows);
  const box = scroller.getBoundingClientRect();
  const offset = target.getBoundingClientRect().top - box.top;
  const shift = offset - anchor.offset;
  if (shift === 0) return anchor;
  scroller.scrollTop += shift;
  return { id: anchor.id, offset: target.getBoundingClientRect().top - box.top };
}

/**
 * Keeps the issue someone is reading in place when issues are added or removed above it, such as by
 * a refresh. The scroller needs `[overflow-anchor:none]`, so that only this moves it, the same way in
 * every browser. It only adjusts when `content` changes, not when a group opens or the window resizes.
 *
 * Returns the callback ref for the scroller element, so that the listener follows it whenever it
 * mounts later or is replaced.
 */
export function useScrollAnchor<Element extends HTMLElement>(
  scrollerRef: RefObject<Element | null>,
  content: unknown,
): (element: Element | null) => void {
  const [scroller, setScroller] = useState<Element | null>(null);
  const anchor = useRef<ScrollAnchor | undefined>(undefined);
  const previous = useRef(content);
  const rows = useRef<HTMLElement[] | null>(null);
  const setScrollerRef = useCallback(
    (element: Element | null) => {
      scrollerRef.current = element;
      setScroller(element);
    },
    [scrollerRef],
  );
  useLayoutEffect(() => {
    if (!scroller) {
      anchor.current = undefined;
      rows.current = null;
      return;
    }
    rows.current = rowsIn(scroller);
    anchor.current = findAnchor(scroller, rows.current);
    const remember = () => {
      const cache = (rows.current ??= rowsIn(scroller));
      anchor.current = findAnchor(scroller, cache);
    };
    scroller.addEventListener('scroll', remember, { passive: true });
    const observer =
      typeof MutationObserver === 'undefined'
        ? undefined
        : new MutationObserver(() => {
            rows.current = null;
          });
    observer?.observe(scroller, { childList: true, subtree: true });
    return () => {
      scroller.removeEventListener('scroll', remember);
      observer?.disconnect();
    };
  }, [scroller]);
  useLayoutEffect(() => {
    if (!scroller || previous.current === content) return;
    previous.current = content;
    const cache = (rows.current = rowsIn(scroller));
    anchor.current = anchor.current ? restoreAnchor(scroller, anchor.current, cache) : findAnchor(scroller, cache);
  }, [content, scroller]);
  return setScrollerRef;
}
