import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { StatusTile } from './StatusTile.tsx';

const color = 'BLUE';

afterEach(cleanup);

/** Shows a tile, and points at it for longer than a tooltip takes to open. */
async function pointAt(name: string, issueCount: number, widths = { scrollWidth: 80, clientWidth: 80 }) {
  const { container } = render(<StatusTile status={{ name, color, issueCount }} />);
  for (const [key, value] of Object.entries(widths)) {
    vi.spyOn(screen.getByText(name), key as keyof typeof widths, 'get').mockReturnValue(value);
  }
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
  await pointAt('Waiting for a review', 1, { scrollWidth: 120, clientWidth: 80 });
  expect(tooltip()).toBe('Waiting for a review: 1 issue');
});
