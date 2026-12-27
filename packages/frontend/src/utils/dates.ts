const DAY = 24 * 60 * 60 * 1000;
const relativeDays = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/**
 * When something ends, such as "today", "tomorrow" or "in 5 days", counted in days of the calendar. Also
 * "today" for a moment that has passed, because the page may be old, or a clock wrong.
 */
export function formatDaysLeft(date: Date): string {
  // In UTC, every day has 24 hours, also when the clock changes here.
  const startOfDay = (day: Date) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
  const days = (startOfDay(date) - startOfDay(new Date())) / DAY;
  return relativeDays.format(Math.max(0, days), 'day');
}
