import type { Priority } from '../../../graphql/graphql.ts';

const LEVELS = { LOW: 1, MEDIUM: 2, HIGH: 3 };
/** What screen readers call each priority. */
export const PRIORITY_NAMES: Record<Priority, string> = {
  NONE: 'No priority',
  LOW: 'Low priority',
  MEDIUM: 'Medium priority',
  HIGH: 'High priority',
  URGENT: 'Urgent',
};

/** How urgent an issue is. Only screen readers say it, unless `isNamed` shows the name too. */
export function PriorityIcon({ priority, isNamed = false }: { priority: Priority; isNamed?: boolean }) {
  const icon = (
    <svg role="img" aria-label={PRIORITY_NAMES[priority]} aria-hidden={isNamed} viewBox="0 0 14 14" className="size-3.5 shrink-0">
      {priority === 'URGENT' && (
        <>
          <rect width="14" height="14" rx="4" className="fill-urgent" />
          <path
            d="M7 3.5v4M7 10v.2"
            strokeWidth="1.8"
            strokeLinecap="round"
            className="stroke-on-urgent"
          />
        </>
      )}
      {priority === 'NONE' && (
        <path d="M2 7h1.5M6.25 7h1.5M10.5 7H12" strokeWidth="1.5" strokeLinecap="round" className="stroke-muted" />
      )}
      {priority !== 'URGENT' &&
        priority !== 'NONE' &&
        [1, 2, 3].map((level) => (
          <rect
            key={level}
            x={level * 4.5 - 3.5}
            y={12 - level * 3}
            width="3"
            height={level * 3 + 1}
            rx="1"
            className={`fill-primary ${level > LEVELS[priority] ? 'opacity-28' : ''}`}
          />
        ))}
    </svg>
  );
  return isNamed ? <>{icon} {PRIORITY_NAMES[priority]}</> : icon;
}
