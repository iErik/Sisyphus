import type { StatusColor } from '../../../graphql/graphql.ts';

const COLORS: Record<StatusColor, string> = {
  GRAY: 'bg-status-gray',
  BLUE: 'bg-status-blue',
  GREEN: 'bg-status-green',
  YELLOW: 'bg-status-yellow',
  ORANGE: 'bg-status-orange',
  PINK: 'bg-status-pink',
  PURPLE: 'bg-status-purple',
  RED: 'bg-status-red',
};

/** The color of a status. Only decorates the name next to it, so screen readers skip it. */
export function StatusDot({ color }: { color: StatusColor }) {
  return <span aria-hidden="true" className={`size-1.75 shrink-0 rounded-full ${COLORS[color]}`} />;
}
