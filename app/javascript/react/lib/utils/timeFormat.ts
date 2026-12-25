import { useSyncExternalStore } from "react";

/**
 * 12-hour (3:45 PM) or 24-hour (15:45) times, everywhere in the app.
 * users.time_format holds "12h", "24h" or null for Auto: whatever the
 * device's locale uses. AuthContext primes the preference from the current
 * user; every time the app shows goes through the formatters below, so no
 * call site picks its own clock.
 */
export type TimeFormatPreference = "12h" | "24h";

export const TIME_FORMAT_OPTIONS: {
  value: TimeFormatPreference | null;
  label: string;
}[] = [
  { value: null, label: "Auto" },
  { value: "12h", label: "12-hour" },
  { value: "24h", label: "24-hour" },
];

export function isTimeFormatPreference(
  value: unknown
): value is TimeFormatPreference {
  return value === "12h" || value === "24h";
}

// Whether the locale (the browser's when none is given) reads 15:45
export function localeUses24Hour(locale?: string): boolean {
  try {
    // hourCycle is missing from this TypeScript lib's resolved options
    const resolved = new Intl.DateTimeFormat(locale, {
      hour: "numeric",
    }).resolvedOptions() as Intl.ResolvedDateTimeFormatOptions & {
      hourCycle?: string;
    };
    if (resolved.hourCycle) {
      return resolved.hourCycle === "h23" || resolved.hourCycle === "h24";
    }
    return resolved.hour12 === false;
  } catch {
    return false;
  }
}

let preference: TimeFormatPreference | null = null;
const listeners = new Set<() => void>();

export function setTimeFormatPreference(next: unknown): void {
  const value = isTimeFormatPreference(next) ? next : null;
  if (value === preference) return;
  preference = value;
  listeners.forEach((listener) => listener());
}

export function getTimeFormatPreference(): TimeFormatPreference | null {
  return preference;
}

// The clock in use: the saved one, else the device locale's
export function uses24Hour(): boolean {
  return preference ? preference === "24h" : localeUses24Hour();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// The clock in use, re-rendering when the setting changes. Memoized
// components that show times (message rows) call it so a change applies
// without a reload.
export function useTimeFormat(): TimeFormatPreference {
  const twentyFour = useSyncExternalStore(subscribe, uses24Hour);
  return twentyFour ? "24h" : "12h";
}

const pad = (n: number) => String(n).padStart(2, "0");

// "3:45 PM" or "15:45" from a wall-clock hour (0-23) and minute.
// withPeriod: false drops the AM/PM, as in the message gutter ("3:45").
export function formatClock(
  hours: number,
  minutes: number,
  { withPeriod = true }: { withPeriod?: boolean } = {}
): string {
  if (uses24Hour()) return `${pad(hours)}:${pad(minutes)}`;
  const clock = `${hours % 12 || 12}:${pad(minutes)}`;
  return withPeriod ? `${clock} ${hours < 12 ? "AM" : "PM"}` : clock;
}

// "3:45 PM" or "15:45", in the browser's time zone
export function formatTime(
  date: Date,
  options: { withPeriod?: boolean } = {}
): string {
  return formatClock(date.getHours(), date.getMinutes(), options);
}

// A whole hour for preset labels: "9 AM" or "09:00"
export function formatHour(hours: number): string {
  if (uses24Hour()) return `${pad(hours)}:00`;
  return `${hours % 12 || 12} ${hours < 12 ? "AM" : "PM"}`;
}

// Intl date-and-time strings ("12/25/2026, 15:45:00") with the clock in
// use. Without options it is toLocaleString()'s date and time.
export function formatLocaleDateTime(
  date: Date,
  options: Intl.DateTimeFormatOptions = {}
): string {
  return date.toLocaleString(undefined, {
    ...options,
    hourCycle: uses24Hour() ? "h23" : "h12",
  });
}
