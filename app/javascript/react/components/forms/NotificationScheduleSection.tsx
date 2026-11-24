import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../../lib/services/users";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import {
  EVERY_DAY,
  SCHEDULE_DAYS,
  ScheduleMode,
  WEEKDAYS,
  dayOn,
  endTimeToMinute,
  minuteToTime,
  scheduleMode,
  scheduleOf,
  timeToMinute,
  toggleDay,
} from "../../lib/utils/notificationSchedule";

/**
 * Notification schedule, as in Slack: notifications only on the
 * chosen days and hours, in the user's time zone. Outside them, no push and
 * no away email; badges still count. The server works out the pause
 * (User#notifications_paused_until_active), so the bell shows it like a
 * manual one.
 */
export const NotificationScheduleSection: React.FC = () => {
  const { user, setUser } = useAuth();
  const saved = scheduleOf(user);
  const [mode, setMode] = useState<ScheduleMode>(scheduleMode(saved.days));
  const [days, setDays] = useState(saved.days);
  const [start, setStart] = useState(minuteToTime(saved.startMinute));
  const [end, setEnd] = useState(minuteToTime(saved.endMinute));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Saved elsewhere (another tab) or loaded late
  useEffect(() => {
    setMode(scheduleMode(saved.days));
    setDays(saved.days);
    setStart(minuteToTime(saved.startMinute));
    setEnd(minuteToTime(saved.endMinute));
  }, [saved.days, saved.startMinute, saved.endMinute]);

  const timeZone = user?.time_zone ?? null;
  const disabled = !user || !timeZone || saving;
  const chosenDays =
    mode === "every_day" ? EVERY_DAY : mode === "weekdays" ? WEEKDAYS : days;
  const startMinute = timeToMinute(start);
  const endMinute = endTimeToMinute(end);
  const overnight =
    startMinute !== null && endMinute !== null && endMinute < startMinute;

  let problem: string | null = null;
  if (chosenDays === 0) problem = "Choose at least one day.";
  else if (startMinute === null || endMinute === null)
    problem = "Enter both times.";
  else if (startMinute === endMinute)
    problem = "The start and end times can't be the same.";

  const changed =
    chosenDays !== saved.days ||
    startMinute !== saved.startMinute ||
    endMinute !== saved.endMinute;

  const changeMode = (next: ScheduleMode) => {
    setMode(next);
    if (next === "every_day") setDays(EVERY_DAY);
    if (next === "weekdays") setDays(WEEKDAYS);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled || problem || startMinute === null || endMinute === null)
      return;

    setSaving(true);
    setError(null);
    try {
      const response = await usersService.update({
        notification_schedule_days: chosenDays,
        notification_schedule_start_minute: startMinute,
        notification_schedule_end_minute: endMinute,
      });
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
        <fieldset disabled={disabled} className="space-y-4 disabled:opacity-60">
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
            <label htmlFor="notification_schedule_mode" className="font-medium">
              Allow notifications:
            </label>
            <select
              id="notification_schedule_mode"
              value={mode}
              onChange={(e) => changeMode(e.target.value as ScheduleMode)}
              className="border border-gray-300 rounded-md px-2 py-1.5 text-sm"
            >
              <option value="every_day">Every day</option>
              <option value="weekdays">Weekdays</option>
              <option value="custom">Custom</option>
            </select>
            <label htmlFor="notification_schedule_start">from</label>
            <input
              id="notification_schedule_start"
              type="time"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className="border border-gray-300 rounded-md px-2 py-1 text-sm"
            />
            <label htmlFor="notification_schedule_end">to</label>
            <input
              id="notification_schedule_end"
              type="time"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className="border border-gray-300 rounded-md px-2 py-1 text-sm"
            />
          </div>

          {mode === "custom" && (
            <div
              role="group"
              aria-label="Days"
              className="flex flex-wrap gap-2"
            >
              {SCHEDULE_DAYS.map((day, index) => (
                <button
                  key={day.label}
                  type="button"
                  aria-pressed={dayOn(days, index)}
                  aria-label={day.label}
                  onClick={() => setDays((current) => toggleDay(current, index))}
                  className={`text-sm font-medium py-1.5 px-3 rounded-md border transition-colors ${
                    dayOn(days, index)
                      ? "bg-parletto-plum text-off-white border-parletto-plum"
                      : "border-gray-300 text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {day.short}
                </button>
              ))}
            </div>
          )}

          {overnight && !problem && (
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
            disabled={!changed || problem !== null}
            className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white text-sm font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save schedule"}
          </button>
        </fieldset>
      </form>
    </section>
  );
};
