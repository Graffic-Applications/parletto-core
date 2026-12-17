// Notification schedule, as the server stores it (User): days a
// bitmask with Monday bit 0 and Sunday bit 6, minutes after local midnight
// in the user's time zone, the end before the start running overnight.
// The server decides when notifications are allowed; this is for the form.

export const EVERY_DAY = 0b1111111;
export const WEEKDAYS = 0b0011111;
export const MINUTES_PER_DAY = 1440;

// Monday first, as the bits are
export const SCHEDULE_DAYS = [
  { label: "Monday", short: "Mon" },
  { label: "Tuesday", short: "Tue" },
  { label: "Wednesday", short: "Wed" },
  { label: "Thursday", short: "Thu" },
  { label: "Friday", short: "Fri" },
  { label: "Saturday", short: "Sat" },
  { label: "Sunday", short: "Sun" },
];

export type ScheduleMode = "every_day" | "weekdays" | "custom";

// Custom: one day's own hours, Monday day 0
export interface NotificationScheduleHours {
  day: number;
  start_minute: number;
  end_minute: number;
}

export interface NotificationSchedule {
  days: number;
  startMinute: number;
  endMinute: number;
  hours: NotificationScheduleHours[];
}

interface ScheduleFields {
  notification_schedule_days?: number;
  notification_schedule_start_minute?: number;
  notification_schedule_end_minute?: number;
  notification_schedule_hours?: NotificationScheduleHours[] | null;
}

export const scheduleOf = (
  user: ScheduleFields | null | undefined
): NotificationSchedule => ({
  days: user?.notification_schedule_days ?? EVERY_DAY,
  startMinute: user?.notification_schedule_start_minute ?? 0,
  endMinute: user?.notification_schedule_end_minute ?? MINUTES_PER_DAY,
  hours: user?.notification_schedule_hours ?? [],
});

// The window that starts on each day, Monday first: [start, end] minutes,
// or null on a day off. Two schedules with the same windows are the same.
export const dayWindows = (
  schedule: NotificationSchedule
): ([number, number] | null)[] =>
  SCHEDULE_DAYS.map((_, index) => {
    if (!dayOn(schedule.days, index)) return null;
    const own = schedule.hours.find((entry) => entry.day === index);
    return own
      ? [own.start_minute, own.end_minute]
      : [schedule.startMinute, schedule.endMinute];
  });

// Anything but every day, all day
export const hasNotificationSchedule = (
  user: ScheduleFields | null | undefined
) =>
  dayWindows(scheduleOf(user)).some(
    (window) => window === null || window[0] !== 0 || window[1] !== MINUTES_PER_DAY
  );

export const scheduleMode = (days: number): ScheduleMode =>
  days === EVERY_DAY ? "every_day" : days === WEEKDAYS ? "weekdays" : "custom";

export const dayOn = (days: number, index: number) => (days & (1 << index)) !== 0;

export const toggleDay = (days: number, index: number) => days ^ (1 << index);

// "09:00" for an <input type="time">; the end of the day is "00:00" too
export const minuteToTime = (minute: number) => {
  const inDay = minute % MINUTES_PER_DAY;
  const hours = String(Math.floor(inDay / 60)).padStart(2, "0");
  const minutes = String(inDay % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
};

// null for an empty or partial value
export const timeToMinute = (value: string): number | null => {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

// An end of 00:00 is midnight at the end of the day
export const endTimeToMinute = (value: string) => {
  const minute = timeToMinute(value);
  return minute === 0 ? MINUTES_PER_DAY : minute;
};

export const isOvernight = (schedule: NotificationSchedule) =>
  schedule.endMinute < schedule.startMinute;
