import type { ReactNode } from 'react';
import { Icon } from '../Icon/Icon.tsx';

const LOOKS = {
  problem: { icon: 'warning', tone: 'text-danger', surface: 'sticky top-3.5 z-1 bg-page' },
  locked: { icon: 'lock', tone: 'text-muted', surface: '' },
} as const;

interface StripProps {
  /** A problem stays in view while the page scrolls. */
  kind: keyof typeof LOOKS;
  children: ReactNode;
}

/** A line across the page, right under the top bar, about everything below it. */
export function Strip({ kind, children }: StripProps) {
  const { icon, tone, surface } = LOOKS[kind];
  return (
    <div className={`${surface} flex min-h-11 shrink-0 items-center gap-2.5 rounded-3xl glass pr-1 pl-4`}>
      <span className={tone}>
        <Icon name={icon} />
      </span>
      {children}
    </div>
  );
}
