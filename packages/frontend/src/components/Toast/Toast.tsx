import { useEffect, useEffectEvent, type ReactNode } from 'react';
import { Icon } from '../Icon/Icon.tsx';

export type ToastTone = 'success' | 'error';

interface ToastProps {
  message: string;
  tone?: ToastTone;
  /** How long it stays, in milliseconds. */
  duration?: number;
  /** Runs when it goes away by itself. */
  onDone?: () => void;
  /** An action, such as a button, next to the message. */
  children?: ReactNode;
}

/** Says that something worked, or why it didn't, at the bottom of the window. Screen readers announce it. */
export function Toast({ message, tone = 'success', duration = 4000, onDone, children }: ToastProps) {
  const done = useEffectEvent(() => { onDone?.(); });
  const hasOnDone = onDone !== undefined;
  useEffect(() => {
    if (!hasOnDone) return;
    const timer = setTimeout(() => { done(); }, duration);
    return () => {
      clearTimeout(timer);
    };
  }, [duration, hasOnDone]);
  const isError = tone === 'error';
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-20 flex justify-center px-4">
      <div
        role={isError ? 'alert' : 'status'}
        aria-live={isError ? 'assertive' : 'polite'}
        aria-atomic="true"
        className={`pointer-events-auto flex items-center gap-2.5 rounded-[22px] border bg-toast py-2.75 pr-4.5 pl-3.5 text-sm shadow-toast ${isError ? 'border-danger-button-line text-danger' : 'border-toast-line text-primary'}`}
      >
        <Icon name={isError ? 'warning' : 'check'} />
        <span>{message}</span>
        {children}
      </div>
    </div>
  );
}
