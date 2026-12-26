import { addDays, addHours, addMinutes, format, isToday, isTomorrow, setHours, startOfDay } from "date-fns";
import { formatHour, formatTime } from "./timeFormat";

// The times "Remind me" offers. Tomorrow at 9 AM is in the
// browser's time zone; the server only gets the resulting instant.
export interface ReminderPreset {
  id: "20m" | "1h" | "3h" | "tomorrow";
  label: string;
  at: (now: Date) => Date;
}

export const REMINDER_PRESETS: ReminderPreset[] = [
  { id: "20m", label: "In 20 minutes", at: (now) => addMinutes(now, 20) },
  { id: "1h", label: "In 1 hour", at: (now) => addHours(now, 1) },
  { id: "3h", label: "In 3 hours", at: (now) => addHours(now, 3) },
  {
    id: "tomorrow",
    // "9 AM" or "09:00", the clock in use when the menu renders
    get label() {
      return `Tomorrow at ${formatHour(9)}`;
    },
    at: (now) => setHours(startOfDay(addDays(now, 1)), 9),
  },
];

// "today at 3:40 PM", "tomorrow at 9:00 AM" or "Nov 2 at 9:00 AM"
export const formatReminderTime = (date: Date | string) => {
  const when = typeof date === "string" ? new Date(date) : date;
  const time = formatTime(when);
  if (isToday(when)) return `today at ${time}`;
  if (isTomorrow(when)) return `tomorrow at ${time}`;
  return `${format(when, "MMM d")} at ${time}`;
};
