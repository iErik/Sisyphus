import { useEffect, useState, type RefObject } from 'react';

interface FadedEdgesProps {
  /**
   * What scrolls sideways. This goes right after it, in an element around both that is just as large. If it can
   * take the focus itself, it needs the class `peer`, so that these stay inside its outline.
   */
  scrollRef: RefObject<HTMLElement | null>;
  /** How wide they are, as a class. Scrolling to something has to leave more room than that. */
  width: string;
}

/** Fades out the left and right edge of something that scrolls sideways, but only where there's more to see. */
export function FadedEdges({ scrollRef, width }: FadedEdgesProps) {
  const [hasMore, setHasMore] = useState({ left: false, right: false });
  // After every render, because what's inside may have changed, or a panel may have opened next to it.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const measure = () => {
      const { scrollLeft, clientWidth, scrollWidth } = element;
      // Browsers round these, so a pixel may be missing at the end.
      const left = scrollLeft > 1;
      const right = scrollLeft + clientWidth < scrollWidth - 1;
      setHasMore((last) => (last.left === left && last.right === right ? last : { left, right }));
    };
    measure();
    element.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      element.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  });
  const look = `pointer-events-none absolute inset-y-0 z-1 from-page to-transparent peer-focus-visible:inset-y-0.5 ${width}`;
  return (
    <>
      {hasMore.left && <div data-faded="left" className={`left-0 bg-linear-to-r peer-focus-visible:left-0.5 ${look}`} />}
      {hasMore.right && <div data-faded="right" className={`right-0 bg-linear-to-l peer-focus-visible:right-0.5 ${look}`} />}
    </>
  );
}
