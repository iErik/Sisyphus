import { afterEach, expect, test, vi } from 'vitest';
import { addDays, formatDay, formatDaysLeft, formatHoursLeft } from './dates.ts';

afterEach(() => {
  vi.useRealTimers();
});

test.each([
  ['days ago, because the page is old or a clock is wrong', new Date(2026, 11, 30), 'today'],
  ['later the same day', new Date(2027, 0, 1, 23, 59), 'today'],
  ['minutes after midnight', new Date(2027, 0, 2, 0, 5), 'tomorrow'],
  ['the end of tomorrow', new Date(2027, 0, 2, 23, 59), 'tomorrow'],
  ['another month', new Date(2027, 1, 1, 0, 5), 'in 31 days'],
])('counts days of the calendar until %s', (_, date, text) => {
  vi.setSystemTime(new Date(2027, 0, 1, 23, 50));
  expect(formatDaysLeft(date)).toBe(text);
});

test.each([
  [24 * 60, 'in 24 hours'],
  [24 * 60 - 1, 'in 23 hours'],
  [60, 'in 1 hour'],
  [59, 'in less than an hour'],
])('counts whole hours: %i minutes', (minutes, text) => {
  vi.setSystemTime(0);
  expect(formatHoursLeft(new Date(minutes * 60_000))).toBe(text);
});

test('says on which day something ends', () => {
  vi.setSystemTime(new Date(2026, 11, 25, 12));
  expect(formatDay(addDays(7))).toBe('Jan 1');
});
