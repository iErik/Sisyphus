import { Tooltip as RadixTooltip } from 'radix-ui';
import { useRef, useState, type ReactElement } from 'react';

/** The parts of a page that can hold a tooltip. The browser shows an open window above everything outside of it. */
const PLACES = 'dialog, main, header';

interface TooltipProps {
  text: string;
  /** Asked each time it would open. Without this, it always does. */
  isNeeded?: () => boolean;
  /** One element, which takes the props of a trigger. */
  children: ReactElement;
}

/** A short text about an element, shortly after someone points at it, or at once when it gets the keyboard focus. */
export function Tooltip({ text, isNeeded = () => true, children }: TooltipProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Where it's open.
  const [place, setPlace] = useState<Element>();
  return (
    <RadixTooltip.Provider delayDuration={400}>
      <RadixTooltip.Root
        open={place !== undefined}
        onOpenChange={(shouldOpen) => {
          setPlace(shouldOpen && isNeeded() ? (triggerRef.current?.closest(PLACES) ?? document.body) : undefined);
        }}
      >
        <RadixTooltip.Trigger ref={triggerRef} asChild>{children}</RadixTooltip.Trigger>
        {/* Away from the element, because it isn't part of a heading's text. */}
        <RadixTooltip.Portal container={place}>
          <RadixTooltip.Content
            sideOffset={6}
            collisionPadding={8}
            className="z-20 max-w-75 rounded-lg border border-menu-line bg-tooltip px-2.5 py-1.5 text-[12px]/4 text-balance wrap-anywhere shadow-tooltip"
          >
            {text}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}
