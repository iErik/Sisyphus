import { expect, test } from 'vitest';
import { slideForCard } from './board-scroll.ts';

test('leaves the board alone when the whole card and its 44px margin are already in view', () => {
  expect(slideForCard({ left: 100, right: 200 }, { left: 0, right: 440 })).toBe(0);
  expect(slideForCard({ left: 100, right: 396 }, { left: 44, right: 440 })).toBe(0);
});

test('slides the columns left just enough to clear the panel and the faded edge', () => {
  expect(slideForCard({ left: 350, right: 450 }, { left: 0, right: 440 })).toBe(54);
  expect(slideForCard({ left: 100, right: 397 }, { left: 0, right: 440 })).toBe(1);
});

test('slides right only when the card and its margin are cut off on the left', () => {
  expect(slideForCard({ left: 10, right: 100 }, { left: 20, right: 440 })).toBe(-54);
  expect(slideForCard({ left: 63, right: 100 }, { left: 20, right: 440 })).toBe(-1);
});

test('takes a different margin when asked', () => {
  expect(slideForCard({ left: 100, right: 437 }, { left: 0, right: 440 }, 4)).toBe(1);
});
