import { cleanup, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, test } from 'vitest';
import { FadedEdges } from './FadedEdges.tsx';

afterEach(cleanup);

/** jsdom has no layout, so this says how large everything is. */
function resize(element: Element | null, sizes: { clientWidth?: number; scrollWidth?: number; scrollLeft?: number }) {
  for (const [name, value] of Object.entries(sizes)) Object.defineProperty(element, name, { value, configurable: true });
}
function Row() {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={ref} id="row" />
      <FadedEdges scrollRef={ref} width="w-10" />
    </>
  );
}
const faded = () => [...document.querySelectorAll<HTMLElement>('[data-faded]')].map((edge) => edge.dataset['faded']);

test('fades only the sides with more, as someone scrolls, the window changes or more comes in', () => {
  const { rerender } = render(<Row />);
  const row = document.querySelector('#row');
  expect(faded()).toEqual([]);
  resize(row, { clientWidth: 100, scrollWidth: 300, scrollLeft: 0 });
  rerender(<Row />);
  expect(faded()).toEqual(['right']);
  resize(row, { scrollLeft: 50 });
  if (row) fireEvent.scroll(row);
  expect(faded()).toEqual(['left', 'right']);
  // Less than a pixel is missing.
  resize(row, { scrollLeft: 199.4 });
  if (row) fireEvent.scroll(row);
  expect(faded()).toEqual(['left']);
  resize(row, { clientWidth: 300, scrollLeft: 0 });
  fireEvent(window, new Event('resize'));
  expect(faded()).toEqual([]);
});
