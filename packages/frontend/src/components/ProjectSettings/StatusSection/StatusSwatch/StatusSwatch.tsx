import type { StatusColor } from '../../../../graphql/graphql.ts';

const TILE_COLORS: Record<StatusColor, string> = { GRAY: 'bg-tile-status-gray', BLUE: 'bg-tile-status-blue', GREEN: 'bg-tile-status-green', YELLOW: 'bg-tile-status-yellow', ORANGE: 'bg-tile-status-orange', PINK: 'bg-tile-status-pink', PURPLE: 'bg-tile-status-purple', RED: 'bg-tile-status-red' };

/** The color of a status, as the same tile shown in project settings. */
export function StatusSwatch({ color, selected = false }: { color: StatusColor; selected?: boolean }) {
  return <span aria-hidden="true" className={`flex h-8 w-11 shrink-0 items-center justify-center rounded-[13px] border-[1.5px] ${selected ? 'border-primary' : 'border-transparent'}`}><span className={`h-6 w-9 rounded-[9px] border border-status-line ${TILE_COLORS[color]}`} /></span>;
}
