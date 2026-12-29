import type { ReactNode } from 'react';
import { Icon } from '../Icon/Icon.tsx';

const LOOKS = {
  problem: { icon: 'warning', tone: 'text-danger', place: 'sticky top-3.5 z-1' },
  locked: { icon: 'lock', tone: 'text-muted', place: '' },
} as const;

interface StripProps {
  /** A problem stays in view while the page scrolls. */
  kind: keyof typeof LOOKS;
  children: ReactNode;
}

/** A line across the page, right under the top bar, about everything below it. */
export function Strip({ kind, children }: StripProps) {
  const { icon, tone, place } = LOOKS[kind];
  return (
    <div
      className={`${place} flex min-h-11 shrink-0 items-center gap-2.5 rounded-3xl border border-strip-line bg-strip pr-1 pl-4`}
    >
      <span className={tone}>
        <Icon name={icon} />
      </span>
      {children}
    </div>
  );
}
