import { Tooltip as RadixTooltip } from 'radix-ui';
import { useRef, useState, type ReactElement, type ReactNode, type SyntheticEvent } from 'react';

/** The parts of a page that can hold a tooltip. The browser shows an open window above everything outside of it. */
const PLACES = 'dialog, main, header';

/** Holds every tooltip. While one is open, the next one opens at once. */
export const TooltipGroup = ({ children }: { children: ReactNode }) => (
  <RadixTooltip.Provider delayDuration={400}>{children}</RadixTooltip.Provider>
);

const LOOKS = {
  text: 'rounded-lg px-2.5 py-1.5 text-[12px]/4',
  card: 'rounded-xl px-3 py-2.25',
};

interface TooltipProps {
  text: ReactNode;
  look?: keyof typeof LOOKS;
  /** Asked before it opens. Without this, it always does. */
  isNeeded?: () => boolean;
  onOpenChange?: (isOpen: boolean) => void;
  /** One element, which takes the props of a trigger. */
  children: ReactElement;
}

/** A short text about an element, shortly after someone points at it, or at once when it gets the keyboard focus. */
export function Tooltip({ text, look = 'text', isNeeded = () => true, onOpenChange, children }: TooltipProps) {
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
        onOpenChange?.(shouldOpen);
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
          className={`z-20 max-w-75 glass-tooltip text-balance wrap-anywhere ${LOOKS[look]}`}
        >
          {text}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
