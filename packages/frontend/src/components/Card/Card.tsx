import type { ReactNode } from 'react';

export interface CardProps {
  title: string;
  description?: string;
  /** Gives the title the focus, so that a screen reader reads a card that took the place of another. */
  isTitleFocused?: boolean;
  children?: ReactNode;
}

/** What a page says when that is all there is on it. */
export function Card({ title, description, isTitleFocused = false, children }: CardProps) {
  return (
    <div className="w-full max-w-114 rounded-[28px] border border-line bg-card px-7 pt-8 pb-7">
      <h1
        ref={isTitleFocused ? focus : undefined}
        tabIndex={isTitleFocused ? -1 : undefined}
        className="text-[28px]/[34px] font-medium tracking-[-0.02em] outline-none"
      >
        {title}
      </h1>
      {description && <p className="mt-2 text-[15px]/6 text-muted">{description}</p>}
      <div className="mt-7 empty:hidden">{children}</div>
    </div>
  );
}

function focus(title: HTMLElement | null): void {
  title?.focus();
}
