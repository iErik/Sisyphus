import type { ReactNode, Ref } from 'react';

const PADDING = { list: 'px-9 py-6.5 max-sm:px-5', form: 'p-7 max-sm:px-5', rows: 'px-7 py-4 max-sm:px-5' };

interface PageSectionProps {
  title: string;
  description?: string;
  /** Shown at the right of the heading, such as "+ Add link". */
  action?: ReactNode;
  /** For moving the focus to the title, when what had it is gone. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** What the card holds, which decides the space around it. */
  contents?: keyof typeof PADDING;
  children: ReactNode;
}

/** A part of a page: a card with its title above it. */
export function PageSection({ title, description, action, titleRef, contents = 'list', children }: PageSectionProps) {
  return (
    <section className="mt-8">
      <div className="flex items-center justify-between gap-4 px-1">
        <div>
          <h2 ref={titleRef} tabIndex={-1} className="font-semibold outline-none">{title}</h2>
          {description && <p className="mt-1 text-xs text-muted">{description}</p>}
        </div>
        {action}
      </div>
      <div className={`mt-3 rounded-[28px] glass-faint ${PADDING[contents]}`}>{children}</div>
    </section>
  );
}
