import { addDays, addHours, addMinutes, format, isToday, isTomorrow, setHours, startOfDay } from "date-fns";
import { formatHour, formatTime } from "./timeFormat";

// How long "Pause notifications" lasts. Tomorrow at 9 AM is in
// the browser's time zone; the server only gets the resulting instant.
export interface NotificationPausePreset {
  id: "30m" | "1h" | "2h" | "tomorrow";
  label: string;
  until: (now: Date) => Date;
}

export const NOTIFICATION_PAUSE_PRESETS: NotificationPausePreset[] = [
  { id: "30m", label: "30 minutes", until: (now) => addMinutes(now, 30) },
  { id: "1h", label: "1 hour", until: (now) => addHours(now, 1) },
  { id: "2h", label: "2 hours", until: (now) => addHours(now, 2) },
  {
    id: "tomorrow",
    // "9 AM" or "09:00", the clock in use when the menu renders
    get label() {
      return `Until tomorrow at ${formatHour(9)}`;
    },
    until: (now) => setHours(startOfDay(addDays(now, 1)), 9),
  },
];

// "Notifications paused until 3:40 PM", or "... until tomorrow at 9:00 AM";
// "Notifications paused by your schedule until 9:00 AM" for the
// notification schedule's
export const formatNotificationsPausedUntil = (
  date: Date | string,
  { bySchedule = false }: { bySchedule?: boolean } = {}
) => {
  const until = typeof date === "string" ? new Date(date) : date;
  const time = formatTime(until);
  let when = `${format(until, "MMM d")} at ${time}`;
  if (isToday(until)) when = time;
  else if (isTomorrow(until)) when = `tomorrow at ${time}`;
  return `Notifications paused${bySchedule ? " by your schedule" : ""} until ${when}`;
};
