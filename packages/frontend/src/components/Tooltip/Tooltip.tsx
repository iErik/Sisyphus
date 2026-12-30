import { Tooltip as RadixTooltip } from 'radix-ui';
import { useRef, useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';

/** The parts of a page that can hold a tooltip. The browser shows an open window above everything outside of it. */
const PLACES = 'dialog, main, header';

/** Holds every tooltip. While one is open, the next one opens at once. */
export const TooltipGroup = ({ children }: { children: ReactNode }) => (
  <RadixTooltip.Provider delayDuration={400}>{children}</RadixTooltip.Provider>
);

interface TooltipProps {
  text: string;
  /** Asked before it opens. Without this, it always does. */
  isNeeded?: () => boolean;
  /** One element, which takes the props of a trigger. */
  children: ReactElement;
}

/** A short text about an element, shortly after someone points at it, or at once when it gets the keyboard focus. */
export function Tooltip({ text, isNeeded = () => true, children }: TooltipProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  // The part of the page that it's open in, if it is.
  const [openIn, setOpenIn] = useState<Element>();
  // Radix would close other tooltips and forget the delay if this waited until `onOpenChange`.
  const stopIfNotNeeded = (event: SyntheticEvent) => {
    if (!isNeeded()) event.preventDefault();
  };
  return (
    <RadixTooltip.Root
      open={openIn !== undefined}
      onOpenChange={(shouldOpen) => {
        setOpenIn(shouldOpen ? (triggerRef.current?.closest(PLACES) ?? document.body) : undefined);
      }}
    >
      <RadixTooltip.Trigger ref={triggerRef} asChild onPointerMove={stopIfNotNeeded} onFocus={stopIfNotNeeded}>
        {children}
      </RadixTooltip.Trigger>
      {/* Away from the element, because it isn't part of a heading's text. */}
      <RadixTooltip.Portal container={openIn}>
        <RadixTooltip.Content
          sideOffset={6}
          collisionPadding={8}
          className="z-20 max-w-75 rounded-lg border border-menu-line bg-tooltip px-2.5 py-1.5 text-[12px]/4 text-balance wrap-anywhere shadow-tooltip"
        >
          {text}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
