import { addDays, addHours, format, setHours, startOfDay } from "date-fns";
import { formatHour } from "./timeFormat";

// The times "Send later" offers besides a custom one. Tomorrow
// at 9 AM is in the browser's time zone; the server only gets the instant.
export interface SendLaterPreset {
  id: "1h" | "tomorrow";
  label: string;
  at: (now: Date) => Date;
}

export const SEND_LATER_PRESETS: SendLaterPreset[] = [
  { id: "1h", label: "In 1 hour", at: (now) => addHours(now, 1) },
  {
    id: "tomorrow",
    // "9 AM" or "09:00", the clock in use when the menu renders
    get label() {
      return `Tomorrow at ${formatHour(9)}`;
    },
    at: (now) => setHours(startOfDay(addDays(now, 1)), 9),
  },
];

// The value a datetime-local input takes, in the browser's time zone
export const toDateTimeLocal = (date: Date) =>
  format(date, "yyyy-MM-dd'T'HH:mm");

// A datetime-local input's value as a Date, or null when it is empty or invalid
export const fromDateTimeLocal = (value: string) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};
