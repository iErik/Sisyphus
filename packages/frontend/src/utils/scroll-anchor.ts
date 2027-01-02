import { useLayoutEffect, useRef, type RefObject } from 'react';

/** The issue at the top of what someone is reading, and its distance from the scroller's top edge. */
export interface ScrollAnchor {
  id: string;
  offset: number;
}

const rowsIn = (scroller: HTMLElement) => [...scroller.querySelectorAll<HTMLElement>('[data-row]')];

/** The first issue in view in a scroller, with its offset from the scroller's top edge. */
export function findAnchor(scroller: HTMLElement): ScrollAnchor | undefined {
  const box = scroller.getBoundingClientRect();
  for (const row of rowsIn(scroller)) {
    const at = row.getBoundingClientRect();
    if (at.bottom <= box.top) continue;
    if (at.top >= box.bottom) break;
    return { id: row.id, offset: at.top - box.top };
  }
  return undefined;
}

/**
 * Puts an issue back where it was, and returns the anchor to keep using. If it is gone, starts from
 * whatever is at the top now.
 */
export function restoreAnchor(scroller: HTMLElement, anchor: ScrollAnchor): ScrollAnchor | undefined {
  const target = rowsIn(scroller).find((row) => row.id === anchor.id);
  if (!target) return findAnchor(scroller);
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
 */
export function useScrollAnchor(scrollerRef: RefObject<HTMLElement | null>, content: unknown): void {
  const anchor = useRef<ScrollAnchor | undefined>(undefined);
  const previous = useRef(content);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const remember = () => {
      anchor.current = findAnchor(scroller);
    };
    remember();
    scroller.addEventListener('scroll', remember, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', remember);
    };
  }, [scrollerRef]);
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || previous.current === content) return;
    previous.current = content;
    anchor.current = anchor.current ? restoreAnchor(scroller, anchor.current) : findAnchor(scroller);
  }, [content, scrollerRef]);
}
