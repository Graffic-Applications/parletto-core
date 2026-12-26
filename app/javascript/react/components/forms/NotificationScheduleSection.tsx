import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../../lib/services/users";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import {
  EVERY_DAY,
  NotificationSchedule,
  NotificationScheduleHours,
  SCHEDULE_DAYS,
  ScheduleMode,
  WEEKDAYS,
  dayOn,
  dayWindows,
  endTimeToMinute,
  minuteToTime,
  scheduleMode,
  scheduleOf,
  timeToMinute,
  toggleDay,
} from "../../lib/utils/notificationSchedule";

// Custom: one row per day, its from–to as the time inputs hold them
interface DayRow {
  start: string;
  end: string;
}

// Time inputs step by 15 minutes, as in Slack
const TIME_STEP_SECONDS = 15 * 60;

const rowsOf = (schedule: NotificationSchedule): DayRow[] =>
  SCHEDULE_DAYS.map((_, index) => {
    const own = schedule.hours.find((entry) => entry.day === index);
    return {
      start: minuteToTime(own?.start_minute ?? schedule.startMinute),
      end: minuteToTime(own?.end_minute ?? schedule.endMinute),
    };
  });

// Custom hours set apart from the start and end, so switching to Custom
// shows them
const hasOwnHours = (schedule: NotificationSchedule) =>
  schedule.hours.some(
    (entry) =>
      entry.start_minute !== schedule.startMinute ||
      entry.end_minute !== schedule.endMinute
  );

const timeInputClass = "border border-gray-300 rounded-md px-2 py-1 text-sm";

// From and to share a phone's width
const phoneTimeInputClass =
  "min-w-0 flex-1 sm:flex-none max-sm:px-1.5 max-sm:[&::-webkit-calendar-picker-indicator]:hidden";

/**
 * Notification schedule, as in Slack: notifications only on the
 * chosen days and hours, in the user's time zone; Custom gives each day its
 * own hours. Outside them, no push and no away email; badges still count.
 * The server works out the pause (User#notifications_paused_until_active),
 * so the bell shows it like a manual one.
 */
export const NotificationScheduleSection: React.FC = () => {
  const { user, setUser } = useAuth();
  const saved = scheduleOf(user);
  const savedMode = hasOwnHours(saved) ? "custom" : scheduleMode(saved.days);
  const savedKey = JSON.stringify(dayWindows(saved));
  const [mode, setMode] = useState<ScheduleMode>(savedMode);
  const [days, setDays] = useState(saved.days);
  const [start, setStart] = useState(minuteToTime(saved.startMinute));
  const [end, setEnd] = useState(minuteToTime(saved.endMinute));
  const [rows, setRows] = useState<DayRow[]>(rowsOf(saved));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Saved elsewhere (another tab) or loaded late
  useEffect(() => {
    setMode(savedMode);
    setDays(saved.days);
    setStart(minuteToTime(saved.startMinute));
    setEnd(minuteToTime(saved.endMinute));
    setRows(rowsOf(saved));
    // savedKey stands for the schedule's windows, so a new user object
    // with the same schedule keeps what is being typed
  }, [savedKey, saved.startMinute, saved.endMinute]);

  const timeZone = user?.time_zone ?? null;
  const disabled = !user || !timeZone || saving;
  const custom = mode === "custom";
  const chosenDays =
    mode === "every_day" ? EVERY_DAY : mode === "weekdays" ? WEEKDAYS : days;
  const startMinute = timeToMinute(start);
  const endMinute = endTimeToMinute(end);
  const overnight =
    startMinute !== null && endMinute !== null && endMinute < startMinute;

  const rowMinutes = rows.map((row) => ({
    start: timeToMinute(row.start),
    end: endTimeToMinute(row.end),
  }));
  const chosenIndexes = SCHEDULE_DAYS.map((_, index) => index).filter(
    (index) => dayOn(chosenDays, index)
  );

  let problem: string | null = null;
  if (chosenDays === 0) problem = "Choose at least one day.";
  else if (!custom) {
    if (startMinute === null || endMinute === null) problem = "Enter both times.";
    else if (startMinute === endMinute)
      problem = "The start and end times can't be the same.";
  } else {
    for (const index of chosenIndexes) {
      const { start: from, end: to } = rowMinutes[index];
      const label = SCHEDULE_DAYS[index].label;
      if (from === null || to === null) problem = `Enter both times for ${label}.`;
      else if (from === to)
        problem = `The start and end times for ${label} can't be the same.`;
      if (problem) break;
    }
  }

  // What Save sends: Custom keeps the first chosen day's hours as the start
  // and end and lists every chosen day's own
  const payload = (() => {
    if (problem) return null;
    if (!custom)
      return {
        notification_schedule_days: chosenDays,
        notification_schedule_start_minute: startMinute as number,
        notification_schedule_end_minute: endMinute as number,
        notification_schedule_hours: [] as NotificationScheduleHours[],
      };
    const hours = chosenIndexes.map((index) => ({
      day: index,
      start_minute: rowMinutes[index].start as number,
      end_minute: rowMinutes[index].end as number,
    }));
    return {
      notification_schedule_days: chosenDays,
      notification_schedule_start_minute: hours[0].start_minute,
      notification_schedule_end_minute: hours[0].end_minute,
      notification_schedule_hours: hours,
    };
  })();

  const changed =
    payload !== null &&
    JSON.stringify(
      dayWindows({
        days: payload.notification_schedule_days,
        startMinute: payload.notification_schedule_start_minute,
        endMinute: payload.notification_schedule_end_minute,
        hours: payload.notification_schedule_hours,
      })
    ) !== savedKey;

  const changeMode = (next: ScheduleMode) => {
    setMode(next);
    if (next === "every_day") setDays(EVERY_DAY);
    if (next === "weekdays") setDays(WEEKDAYS);
    // Custom starts from what the form shows: those days, at those hours
    if (next === "custom" && !hasOwnHours(saved))
      setRows(SCHEDULE_DAYS.map(() => ({ start, end })));
  };

  const changeRow = (index: number, field: keyof DayRow, value: string) =>
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled || !payload) return;

    setSaving(true);
    setError(null);
    try {
      const response = await usersService.update(payload);
      setUser(response.user);
      toast.success("Notification schedule saved");
    } catch (err) {
      setError(extractErrorMessage(err, "Failed to save the schedule."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="notification-schedule-heading"
      className="bg-white border border-gray-200 rounded-lg p-6 mt-6"
    >
      <h3
        id="notification-schedule-heading"
        className="text-lg font-semibold text-gray-900 mb-2"
      >
        Notification schedule
      </h3>
      <p className="text-sm text-gray-600 mb-4">
        You'll only receive notifications in the hours you choose. Outside of
        those times, notifications will be paused. Unread badges still count
        as usual.
      </p>

      {!timeZone && (
        <p
          className="text-sm text-yellow-700 mb-4"
          data-testid="notification-schedule-time-zone-missing"
        >
          Set your time zone first, in{" "}
          <Link
            to="/user/settings/about"
            className="text-parletto-plum hover:underline"
          >
            About Me
          </Link>
          , so the schedule follows your local time.
        </p>
      )}

      <form onSubmit={save}>
        <fieldset disabled={disabled} className="min-w-0 space-y-4 disabled:opacity-60">
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
            <label htmlFor="notification_schedule_mode" className="font-medium">
              Allow notifications:
            </label>
            <select
              id="notification_schedule_mode"
              value={mode}
              onChange={(e) => changeMode(e.target.value as ScheduleMode)}
              className="border border-gray-300 rounded-md pl-2 py-1.5 text-sm bg-white"
            >
              <option value="every_day">Every day</option>
              <option value="weekdays">Weekdays</option>
              <option value="custom">Custom</option>
            </select>
            {/* Wraps as one: on a phone it takes its own line, the two times
                sharing the width. Their text is 16px there, so the clock
                icon goes (phones open their own picker on a tap) */}
            {!custom && (
              <div className="flex items-center gap-1.5 w-full sm:w-auto sm:gap-2">
                <label htmlFor="notification_schedule_start">from</label>
                <input
                  id="notification_schedule_start"
                  type="time"
                  step={TIME_STEP_SECONDS}
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  className={`${timeInputClass} ${phoneTimeInputClass}`}
                />
                <label htmlFor="notification_schedule_end">to</label>
                <input
                  id="notification_schedule_end"
                  type="time"
                  step={TIME_STEP_SECONDS}
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  className={`${timeInputClass} ${phoneTimeInputClass}`}
                />
              </div>
            )}
          </div>

          {custom && (
            <div role="group" aria-label="Days" className="space-y-2">
              {SCHEDULE_DAYS.map((day, index) => {
                const on = dayOn(days, index);
                const { start: from, end: to } = rowMinutes[index];
                const rowOvernight = from !== null && to !== null && to < from;
                return (
                  <div
                    key={day.label}
                    className="flex flex-wrap items-center gap-2 text-sm text-gray-700"
                    data-schedule-day={index}
                  >
                    <label className="flex items-center gap-2 w-32">
                      <input
                        type="checkbox"
                        checked={on}
                        aria-label={day.label}
                        onChange={() => setDays((current) => toggleDay(current, index))}
                      />
                      <span className="font-medium">{day.label}</span>
                    </label>
                    <input
                      id={`notification_schedule_start_${index}`}
                      type="time"
                      step={TIME_STEP_SECONDS}
                      aria-label={`${day.label} from`}
                      value={rows[index].start}
                      disabled={!on}
                      onChange={(e) => changeRow(index, "start", e.target.value)}
                      className={`${timeInputClass} disabled:opacity-50`}
                    />
                    <span aria-hidden="true">to</span>
                    <input
                      id={`notification_schedule_end_${index}`}
                      type="time"
                      step={TIME_STEP_SECONDS}
                      aria-label={`${day.label} to`}
                      value={rows[index].end}
                      disabled={!on}
                      onChange={(e) => changeRow(index, "end", e.target.value)}
                      className={`${timeInputClass} disabled:opacity-50`}
                    />
                    {on && rowOvernight && (
                      <span className="text-gray-500">(next day)</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!custom && overnight && !problem && (
            <p className="text-sm text-gray-600" data-testid="notification-schedule-overnight">
              Overnight: from {start} until {end} the next day.
            </p>
          )}
          {timeZone && (
            <p className="text-sm text-gray-500">Times are in {timeZone}.</p>
          )}
          {(problem || error) && (
            <p className="text-sm text-error" role="alert">
              {error ?? problem}
            </p>
          )}

          <button
            type="submit"
            disabled={!changed}
            className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white text-sm font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save schedule"}
          </button>
        </fieldset>
      </form>
    </section>
  );
};
