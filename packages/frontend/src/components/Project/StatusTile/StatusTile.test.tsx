import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { TooltipGroup } from '../../Tooltip/Tooltip.tsx';
import { StatusTile } from './StatusTile.tsx';

const color = 'BLUE';

afterEach(cleanup);

/** Shows a tile, and points at it for longer than a tooltip takes to open. */
async function pointAt(name: string, issueCount: number, textWidth = 80) {
  const { container } = render(<StatusTile status={{ name, color, issueCount }} />, { wrapper: TooltipGroup });
  // jsdom has no layout.
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, textWidth);
  vi.spyOn(screen.getByText(name), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 80));
  const tile = container.firstElementChild;
  if (tile) fireEvent.pointerMove(tile);
  await new Promise((resolve) => setTimeout(resolve, 450));
  return tile;
}
const tooltip = () => screen.queryByRole('tooltip')?.textContent;

test('shows a count up to 999, without a tooltip if everything fits', async () => {
  const tile = await pointAt('To do', 999);
  expect(tile?.textContent).toBe('To do 999');
  expect(tooltip()).toBeUndefined();
});

test('shows a higher count as 999+, and the exact one to screen readers and in the tooltip', async () => {
  const tile = await pointAt('To do', 1000);
  expect(screen.getByText('999+').ariaHidden).toBe('true');
  expect(tile?.textContent).toBe('To do 999+1,000');
  expect(tooltip()).toBe('To do: 1,000 issues');
});

test('shows a name in the tooltip if it’s cut off', async () => {
  await pointAt('Waiting for a review', 1, 80.1);
  expect(tooltip()).toBe('Waiting for a review: 1 issue');
});
