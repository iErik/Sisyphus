const DAY = 24 * 60 * 60 * 1000;
const relativeDays = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** Such as "today", "tomorrow" or "in 5 days", counted in days of the calendar. */
export function formatDaysFromNow(date: Date): string {
  // In UTC, every day has 24 hours, also when the clock changes here.
  const startOfDay = (day: Date) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
  return relativeDays.format((startOfDay(date) - startOfDay(new Date())) / DAY, 'day');
}
