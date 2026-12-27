import type { ReactNode, Ref } from 'react';

interface PageSectionProps {
  title: string;
  description: string;
  /** For moving the focus to the title, when what had it is gone. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** The space inside the card, as Tailwind classes. */
  padding?: string;
  children: ReactNode;
}

/** A part of a page: a card with its title above it. */
export function PageSection({
  title,
  description,
  titleRef,
  padding = 'px-9 py-6.5 max-sm:px-5',
  children,
}: PageSectionProps) {
  return (
    <section className="mt-8">
      <h2 ref={titleRef} tabIndex={-1} className="px-1 font-semibold outline-none">
        {title}
      </h2>
      <p className="mt-1 px-1 text-xs text-muted">{description}</p>
      <div className={`mt-3 rounded-[28px] border border-line bg-card ${padding}`}>{children}</div>
    </section>
  );
}
