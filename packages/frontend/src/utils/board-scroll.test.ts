import { expect, test } from 'vitest';
import { slideForCard } from './board-scroll.ts';

test('leaves the board alone when the whole card is already in view', () => {
  expect(slideForCard({ left: 100, right: 200 }, { left: 0, right: 440 })).toBe(0);
  expect(slideForCard({ left: 100, right: 436 }, { left: 0, right: 440 })).toBe(0);
});

test('slides the columns left just enough when the panel would cover the card', () => {
  expect(slideForCard({ left: 350, right: 450 }, { left: 0, right: 440 })).toBe(14);
  expect(slideForCard({ left: 100, right: 437 }, { left: 0, right: 440 })).toBe(1);
});

test('slides right only when the card is cut off on the left', () => {
  expect(slideForCard({ left: 10, right: 100 }, { left: 20, right: 440 })).toBe(-14);
});
