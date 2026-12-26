import type { ReactNode } from 'react';

interface CardLayoutProps {
  title: string;
  description?: string;
  children: ReactNode;
}

/** A page with one card, without the top bar. For what people see before they are in the app. */
export function CardLayout({ title, description, children }: CardLayoutProps) {
  return (
    // The card starts at a fixed height, so that it doesn't jump when an error appears.
    <div className="flex flex-col items-center gap-6 px-4 pt-18 pb-6">
      <header className="font-semibold">Sisyphus</header>
      <main className="w-full max-w-114 rounded-[28px] border border-line bg-card px-7 pt-8 pb-7">
        <h1 className="text-[28px]/[34px] font-medium tracking-[-0.02em]">{title}</h1>
        {description && <p className="mt-2 text-[15px]/6 text-muted">{description}</p>}
        <div className="mt-7">{children}</div>
      </main>
    </div>
  );
}
