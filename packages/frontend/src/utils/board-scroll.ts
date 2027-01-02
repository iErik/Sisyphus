// Keeps the outline and glow of a card in view, as the column's own padding does vertically.
const MARGIN = 4;

/**
 * How much to add to a horizontal scroller's `scrollLeft` so that the whole card is in view.
 * It is zero when the card is already in view, so opening a panel never moves the board for nothing.
 */
export function slideForCard(
  card: { left: number; right: number },
  board: { left: number; right: number },
  margin = MARGIN,
): number {
  if (card.right + margin > board.right) return card.right + margin - board.right;
  if (card.left - margin < board.left) return card.left - margin - board.left;
  return 0;
}
