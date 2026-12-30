import type { StatusColor } from '../graphql/graphql.ts';

/** What the glow of a card, a row and the panel takes its color from, for each status color. */
export const GLOWS: Record<StatusColor, string> = {
  GRAY: '[--card-glow:var(--color-status-gray)]',
  BLUE: '[--card-glow:var(--color-status-blue)]',
  GREEN: '[--card-glow:var(--color-status-green)]',
  YELLOW: '[--card-glow:var(--color-status-yellow)]',
  ORANGE: '[--card-glow:var(--color-status-orange)]',
  PINK: '[--card-glow:var(--color-status-pink)]',
  PURPLE: '[--card-glow:var(--color-status-purple)]',
  RED: '[--card-glow:var(--color-status-red)]',
};
