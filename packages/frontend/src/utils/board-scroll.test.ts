import { expect, test } from 'vitest';
import { slideForCard } from './board-scroll.ts';

test('leaves the board alone when the whole card is clear of the faded edges', () => {
  expect(slideForCard({ left: 100, right: 200 }, { left: 0, right: 440 })).toBe(0);
  expect(slideForCard({ left: 44, right: 396 }, { left: 0, right: 440 })).toBe(0);
});

test('slides the columns left just enough when the panel would cover the card or its fade', () => {
  // 44 pixels keeps the outline of 4 and the faded edge of 40 clear.
  expect(slideForCard({ left: 350, right: 450 }, { left: 0, right: 440 })).toBe(54);
  expect(slideForCard({ left: 100, right: 397 }, { left: 0, right: 440 })).toBe(1);
});

test('slides right only when the card is cut off on the left or fades there', () => {
  expect(slideForCard({ left: 60, right: 150 }, { left: 20, right: 440 })).toBe(-4);
  expect(slideForCard({ left: 54, right: 144 }, { left: 20, right: 440 })).toBe(-10);
});
