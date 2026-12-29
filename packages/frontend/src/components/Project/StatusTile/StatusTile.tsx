import type { StatusColor } from '../../../graphql/graphql.ts';

const COLORS: Record<StatusColor, string> = {
  GRAY: 'bg-tile-status-gray',
  BLUE: 'bg-tile-status-blue',
  GREEN: 'bg-tile-status-green',
  YELLOW: 'bg-tile-status-yellow',
  ORANGE: 'bg-tile-status-orange',
  PINK: 'bg-tile-status-pink',
  PURPLE: 'bg-tile-status-purple',
  RED: 'bg-tile-status-red',
};

interface StatusTileProps {
  status: { name: string; color: StatusColor; issueCount: number };
}

/** The name of a status and how many issues have it, in its glowing color. */
export function StatusTile({ status: { name, color, issueCount } }: StatusTileProps) {
  return (
    <div
      className={`flex h-14 items-center gap-2.5 rounded-[20px] border border-status-line pr-4 pl-4.25 inset-shadow-[0_0_16px_var(--color-status-glow)] ${COLORS[color]}`}
    >
      <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>{' '}
      <span className="font-count text-[32px]/8 font-black">{issueCount}</span>
    </div>
  );
}
