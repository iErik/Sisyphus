import type { ComponentProps } from 'react';

interface ButtonProps extends Omit<ComponentProps<'button'>, 'className' | 'aria-disabled'> {
  isBusy: boolean;
  /** Takes the place of the normal label while busy. */
  busyLabel: string;
}

/**
 * The main button of a page. It can still be pressed while busy, because a disabled button would lose
 * the focus. So whatever it does has to ignore a second press.
 */
export function Button({ isBusy, busyLabel, children, ...button }: ButtonProps) {
  const look = isBusy ? 'bg-field text-disabled' : 'bg-action font-semibold text-on-action';
  return (
    <button
      {...button}
      aria-disabled={isBusy}
      className={`h-11 w-full rounded-full border border-line outline-offset-2 outline-primary focus-visible:outline-2 ${look}`}
    >
      {isBusy ? busyLabel : children}
    </button>
  );
}
