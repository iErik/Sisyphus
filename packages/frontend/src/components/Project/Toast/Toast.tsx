import { useEffect, useEffectEvent } from 'react';
import { Icon } from '../../Icon/Icon.tsx';

export type ToastTone = 'success' | 'error';

interface ToastProps {
  message: string;
  /** Changes on every message, so the same text copied twice resets the timer. */
  sequence: number;
  tone?: ToastTone;
  onDone: () => void;
}

/** Says that something worked, or why it didn't, at the bottom of the window. Screen readers announce it. */
export function Toast({ message, sequence, tone = 'success', onDone }: ToastProps) {
  const done = useEffectEvent(() => { onDone(); });
  useEffect(() => {
    if (message === '') return;
    const timer = setTimeout(() => { done(); }, 4000);
    return () => {
      clearTimeout(timer);
    };
  }, [message, sequence]);
  const isError = tone === 'error';
  const shown = message !== '';
  return (
    <div className={shown ? 'pointer-events-none fixed inset-x-0 bottom-6 z-20 flex justify-center px-4' : 'sr-only'}>
      <div
        role={shown ? (isError ? 'alert' : 'status') : undefined}
        aria-live={isError ? 'assertive' : 'polite'}
        aria-atomic="true"
        className={shown ? `flex items-center gap-2.5 rounded-[22px] border bg-toast py-2.75 pr-4.5 pl-3.5 text-sm shadow-toast ${isError ? 'border-danger-button-line text-danger' : 'border-toast-line text-primary'}` : ''}
      >
        {shown && (
          <>
            <Icon name={isError ? 'warning' : 'check'} />
            <span>{message}</span>
          </>
        )}
      </div>
    </div>
  );
}
