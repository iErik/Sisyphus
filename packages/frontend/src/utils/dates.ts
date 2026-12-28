const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });
const relativeHours = new Intl.RelativeTimeFormat('en');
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

/** When something ends within a day or so, such as "in 23 hours" or "in less than an hour". */
export function formatHoursLeft(date: Date): string {
  const hours = Math.floor((date.getTime() - Date.now()) / HOUR);
  return hours < 1 ? 'in less than an hour' : relativeHours.format(hours, 'hour');
}

/** The moment that many times 24 hours from now, which is how the server counts days too. */
export function addDays(days: number): Date {
  return new Date(Date.now() + days * DAY);
}

/** Such as "Jan 1", in the time zone of whoever reads it. */
export function formatDay(date: Date): string {
  return shortDate.format(date);
}
