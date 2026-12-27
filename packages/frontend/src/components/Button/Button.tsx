import type { ComponentProps } from 'react';

const LOOKS = {
  main: 'border-line bg-action font-semibold text-on-action',
  secondary: 'border-line bg-field',
  danger: 'border-danger-button-line bg-danger-button font-semibold text-danger',
};

interface ButtonProps extends Omit<ComponentProps<'button'>, 'className' | 'aria-disabled'> {
  look: keyof typeof LOOKS;
  /** It can still be pressed while busy, as `PrimaryButton` can. So whatever it does has to ignore that. */
  isBusy?: boolean;
}

/** A button as wide as its label. */
export function Button({ look, type = 'button', isBusy = false, ...button }: ButtonProps) {
  return (
    <button
      {...button}
      type={type}
      aria-disabled={isBusy}
      className={`h-9 rounded-full border px-4 outline-offset-2 outline-primary focus-visible:outline-2 ${isBusy ? 'border-line bg-field text-disabled' : LOOKS[look]}`}
    />
  );
}
