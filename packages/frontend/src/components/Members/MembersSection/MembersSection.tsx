import type { ReactNode } from 'react';

interface MembersSectionProps {
  title: string;
  description: string;
  children: ReactNode;
}

/** A part of the members page: a card with its title above it. */
export function MembersSection({ title, description, children }: MembersSectionProps) {
  return (
    <section className="mt-8">
      <h2 className="px-1 font-semibold">{title}</h2>
      <p className="mt-1 px-1 text-xs text-muted">{description}</p>
      <div className="mt-3 rounded-[28px] border border-line bg-card px-9 py-6.5 max-sm:px-5">{children}</div>
    </section>
  );
}
