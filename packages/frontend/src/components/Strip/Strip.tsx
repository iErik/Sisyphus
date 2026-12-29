import type { ReactNode } from 'react';
import { Icon } from '../Icon/Icon.tsx';

interface StripProps {
  title: string;
  message: string;
  /** What changes all the time, so that screen readers don't announce it. */
  detail?: ReactNode;
  /** What someone can do about it. */
  children?: ReactNode;
}

/** A message about the whole page, below the top bar. It stays in view while the page scrolls. */
export function Strip({ title, message, detail, children }: StripProps) {
  return (
    <div className="sticky top-3.5 z-1 flex h-11 shrink-0 items-center gap-2.5 rounded-full border border-strip-line bg-strip pr-1 pl-4">
      <span className="text-danger">
        <Icon name="warning" />
      </span>
      <p role="alert" className="shrink-0 text-muted">
        <strong className="mr-1.5 font-semibold text-primary">{title}</strong> {message}
      </p>
      <span className="min-w-0 flex-1 truncate text-muted">{detail}</span>
      {children}
    </div>
  );
}
