import {
  differenceInCalendarDays,
  format,
  isThisYear,
  isToday,
  isYesterday,
  formatDistanceToNow,
} from "date-fns";
import { formatLocaleDateTime, formatTime } from "./timeFormat";

/**
 * Format a date string for message timestamps.
 * Returns "today at 3:45 PM", "yesterday at 3:45 PM", "Jan 15 at 3:45 PM",
 * or, from before this calendar year, "Jan 15, 2024 at 3:45 PM"
 * (15:45 on a 24-hour clock, see timeFormat.ts)
 */
export function formatMessageTime(dateString: string): string {
  const date = new Date(dateString);
  const timeStr = formatTime(date);

  if (isToday(date)) {
    return `today at ${timeStr}`;
  } else if (isYesterday(date)) {
    return `yesterday at ${timeStr}`;
  } else if (isThisYear(date)) {
    return `${format(date, "MMM d")} at ${timeStr}`;
  } else {
    return `${format(date, "MMM d, yyyy")} at ${timeStr}`;
  }
}

/**
 * Format a date string for the gutter of a grouped message.
 * Returns "3:45", or "15:45" on a 24-hour clock
 */
export function formatGutterTime(dateString: string): string {
  return formatTime(new Date(dateString), { withPeriod: false });
}

/**
 * Format a date string with full date and time.
 * Returns "Jan 15, 2024, 3:45 PM"
 */
export function formatFullDateTime(dateString: string): string {
  const date = new Date(dateString);
  return `${format(date, "MMM d, yyyy")}, ${formatTime(date)}`;
}

/**
 * Format a date string with weekday, full date and time, as the title of a
 * message's time. Returns "Tuesday, January 15, 2024 at 3:45 PM"
 */
export function formatWeekdayDateTime(dateString: string): string {
  const date = new Date(dateString);
  return `${format(date, "EEEE, MMMM d, yyyy")} at ${formatTime(date)}`;
}

/**
 * Format a date string with full date only.
 * Returns "January 15, 2024"
 */
export function formatFullDate(dateString: string): string {
  const date = new Date(dateString);
  return format(date, "MMMM d, yyyy");
}

/**
 * Format a date string with full date and time (long format).
 * Returns "January 15, 2024, 3:45 PM"
 */
export function formatLongDateTime(dateString: string): string {
  const date = new Date(dateString);
  return `${format(date, "MMMM d, yyyy")}, ${formatTime(date)}`;
}

/**
 * Format a date string using default locale string.
 * Returns the default toLocaleString() format, with the clock in use
 */
export function formatLocaleString(dateString: string): string {
  const date = new Date(dateString);
  return formatLocaleDateTime(date);
}

/**
 * Format a relative time (e.g., "2 hours ago", "3 days ago")
 */
export function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  return formatDistanceToNow(date, { addSuffix: true });
}


/**
 * Format a date string for a conversation list, as Slack mobile's DMs:
 * "3:45 PM" today, "Yesterday", "Mon" within the week, "Jan 15" this year
 * and "Jan 15, 2024" before it
 */
export function formatListTime(dateString: string): string {
  const date = new Date(dateString);
  if (isToday(date)) return formatTime(date);
  if (isYesterday(date)) return "Yesterday";
  if (differenceInCalendarDays(new Date(), date) < 7) return format(date, "EEE");
  if (isThisYear(date)) return format(date, "MMM d");
  return format(date, "MMM d, yyyy");
}
