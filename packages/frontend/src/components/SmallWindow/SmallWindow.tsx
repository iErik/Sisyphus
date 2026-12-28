import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';

interface SmallWindowProps {
  title: string;
  description: string;
  /** Keeps the window open at Escape, because someone still has to see or do something in it. */
  staysOpen: boolean;
  /** Runs at Escape. */
  onClose: () => void;
  children: ReactNode;
}

/**
 * A window over the dimmed page, which nobody can use until it closes. This is the browser's own
 * dialog, which keeps the focus inside and then gives it back. Radix's adds a style that the server's
 * security policy blocks.
 */
export function SmallWindow({ title, description, staysOpen, onClose, children }: SmallWindowProps) {
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  /** What has the focus in the window, or had it last. */
  const focusedRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      closedby={staysOpen ? 'none' : 'closerequest'}
      className="m-auto w-120 max-w-[calc(100vw-2rem)] rounded-[32px] border border-menu-line bg-card px-7 pt-7 pb-6 text-primary shadow-window backdrop:bg-page/72"
      onFocus={({ target }) => {
        focusedRef.current = target;
      }}
      onCancel={(event) => {
        if (staysOpen) event.preventDefault();
      }}
      onClose={({ currentTarget: dialog }) => {
        // React's development mode closes it and opens it again.
        if (dialog.open) return;
        // Browsers that don't know `closedby` close it at a second Escape, whatever `onCancel` does.
        if (!staysOpen) {
          onClose();
          return;
        }
        // Opening it moves the focus to the first button.
        const focused = focusedRef.current;
        dialog.showModal();
        focused?.focus();
      }}
    >
      <h2 id={`${id}-title`} className="text-[28px]/[34px] font-medium tracking-[-0.02em] wrap-anywhere">
        {title}
      </h2>
      <p id={`${id}-description`} className="mt-3 text-[15px]/6 wrap-anywhere text-notice">
        {description}
      </p>
      {children}
    </dialog>
  );
}
