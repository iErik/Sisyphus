import type { ReactNode } from 'react';
import { useServerInfo } from '../../utils/server-info.ts';
import { VersionLine } from '../VersionLine/VersionLine.tsx';

interface CardLayoutProps {
  title: string;
  description?: string;
  /** Gives the title the focus, so that a screen reader reads a card that took the place of another. */
  isTitleFocused?: boolean;
  children?: ReactNode;
}

/** A page with one card, without the top bar. For what people see before they are in the app. */
export function CardLayout({ title, description, isTitleFocused = false, children }: CardLayoutProps) {
  const server = useServerInfo();
  return (
    // The card starts at a fixed height, so that it doesn't jump when an error appears.
    <div className="flex flex-col items-center gap-6 px-4 pt-18 pb-6">
      <header className="font-semibold">Sisyphus</header>
      <main className="w-full max-w-114 rounded-[28px] border border-line bg-card px-7 pt-8 pb-7">
        <h1
          ref={isTitleFocused ? focus : undefined}
          tabIndex={isTitleFocused ? -1 : undefined}
          className="text-[28px]/[34px] font-medium tracking-[-0.02em] outline-none"
        >
          {title}
        </h1>
        {description && <p className="mt-2 text-[15px]/6 text-muted">{description}</p>}
        <div className="mt-7 empty:hidden">{children}</div>
      </main>
      {server && (
        <footer className="max-w-full text-center text-xs wrap-anywhere text-muted">
          <VersionLine server={server} className="rounded-full px-2 outline-primary focus-visible:outline-2" />
        </footer>
      )}
    </div>
  );
}

function focus(title: HTMLElement | null): void {
  title?.focus();
}
