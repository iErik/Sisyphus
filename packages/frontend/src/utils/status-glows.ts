import type { StatusColor } from '../graphql/graphql.ts';

/**
 * What a card, a row, the panel or a status tile takes from its status color, for each of the eight colors.
 * The values live in styles.css; these only choose which ones.
 */
export const GLOWS: Record<StatusColor, string> = {
  GRAY: '[--status-deep:var(--color-status-deep-gray)] [--status-inner:var(--color-status-inner-gray)] [--status-bright:var(--color-status-bright-gray)] [--status-rim:var(--color-status-rim-gray)] [--tile-shadow:var(--color-status-tile-shadow-gray)]',
  BLUE: '[--status-deep:var(--color-status-deep-blue)] [--status-inner:var(--color-status-inner-blue)] [--status-bright:var(--color-status-bright-blue)] [--status-rim:var(--color-status-rim-blue)] [--tile-shadow:var(--color-status-tile-shadow-blue)]',
  GREEN: '[--status-deep:var(--color-status-deep-green)] [--status-inner:var(--color-status-inner-green)] [--status-bright:var(--color-status-bright-green)] [--status-rim:var(--color-status-rim-green)] [--tile-shadow:var(--color-status-tile-shadow-green)]',
  YELLOW: '[--status-deep:var(--color-status-deep-yellow)] [--status-inner:var(--color-status-inner-yellow)] [--status-bright:var(--color-status-bright-yellow)] [--status-rim:var(--color-status-rim-yellow)] [--tile-shadow:var(--color-status-tile-shadow-yellow)]',
  ORANGE: '[--status-deep:var(--color-status-deep-orange)] [--status-inner:var(--color-status-inner-orange)] [--status-bright:var(--color-status-bright-orange)] [--status-rim:var(--color-status-rim-orange)] [--tile-shadow:var(--color-status-tile-shadow-orange)]',
  PINK: '[--status-deep:var(--color-status-deep-pink)] [--status-inner:var(--color-status-inner-pink)] [--status-bright:var(--color-status-bright-pink)] [--status-rim:var(--color-status-rim-pink)] [--tile-shadow:var(--color-status-tile-shadow-pink)]',
  PURPLE: '[--status-deep:var(--color-status-deep-purple)] [--status-inner:var(--color-status-inner-purple)] [--status-bright:var(--color-status-bright-purple)] [--status-rim:var(--color-status-rim-purple)] [--tile-shadow:var(--color-status-tile-shadow-purple)]',
  RED: '[--status-deep:var(--color-status-deep-red)] [--status-inner:var(--color-status-inner-red)] [--status-bright:var(--color-status-bright-red)] [--status-rim:var(--color-status-rim-red)] [--tile-shadow:var(--color-status-tile-shadow-red)]',
};
