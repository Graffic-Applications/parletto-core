import {
  format,
  isThisYear,
  isToday,
  isYesterday,
  parseISO,
  startOfDay,
  subDays,
  subMonths,
} from "date-fns";

// The date divider's label, as in Slack: "Today", "Yesterday",
// "Monday, December 21st", or with the year before this one
export function dateDividerLabel(date: Date): string {
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  return format(date, isThisYear(date) ? "EEEE, MMMM do" : "EEEE, MMMM do, yyyy");
}

export interface JumpToDatePreset {
  label: string;
  // The local midnight it jumps to; null is the newest message
  date: (now: Date) => Date | null;
}

// The date divider's menu (PCORE-823), before "Jump to a specific date…"
export const JUMP_TO_DATE_PRESETS: JumpToDatePreset[] = [
  { label: "Most recent", date: () => null },
  { label: "Today", date: (now) => startOfDay(now) },
  { label: "Yesterday", date: (now) => startOfDay(subDays(now, 1)) },
  { label: "Last week", date: (now) => startOfDay(subDays(now, 7)) },
  { label: "Last month", date: (now) => startOfDay(subMonths(now, 1)) },
];

// A date input's value ("2026-12-25") for the day of date
export const toDateInputValue = (date: Date) => format(date, "yyyy-MM-dd");

// The local midnight of a date input's value, or null when incomplete
export function fromDateInputValue(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = parseISO(value);
  return Number.isNaN(date.getTime()) ? null : startOfDay(date);
}
