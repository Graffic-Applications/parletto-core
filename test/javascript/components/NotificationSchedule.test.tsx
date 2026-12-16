/**
 * Notification schedule in Settings → Notifications: Every day,
 * Weekdays or Custom days (each with its own hours), from–to in the user's
 * time zone, overnight
 * windows, the form held back until a time zone is set, and a pause the
 * schedule makes shown without Resume.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../../../app/javascript/react/contexts/AuthContext";
import { UserSettingsNotificationsPage } from "../../../app/javascript/react/components/pages/UserSettingsNotificationsPage";
import { usersService } from "../../../app/javascript/react/lib/services/users";
import { BrowserNotifications } from "../../../app/javascript/react/lib/utils/browserNotifications";
import {
  endTimeToMinute,
  hasNotificationSchedule,
  minuteToTime,
  timeToMinute,
} from "../../../app/javascript/react/lib/utils/notificationSchedule";

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { current: jest.fn(), update: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/assetAuth", () => ({
  assetAuthService: { issueAssetCookie: jest.fn().mockResolvedValue(false) },
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const me = {
  id: 1,
  name: "Me",
  email: "me@example.com",
  time_zone: "Europe/Berlin",
  notification_schedule_days: 127,
  notification_schedule_start_minute: 0,
  notification_schedule_end_minute: 1440,
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
};

const current = usersService.current as jest.Mock;
const update = usersService.update as jest.Mock;

let container: HTMLDivElement;
let root: Root;

const render = async () => {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <AuthProvider>
          <UserSettingsNotificationsPage />
        </AuthProvider>
      </MemoryRouter>
    );
  });
};

const section = () =>
  container.querySelector(
    "section[aria-labelledby='notification-schedule-heading']"
  ) as HTMLElement;

const select = () =>
  section().querySelector("#notification_schedule_mode") as HTMLSelectElement;

const input = (id: string) =>
  section().querySelector(`#${id}`) as HTMLInputElement;

const button = (text: string) =>
  Array.from(container.querySelectorAll("button")).find(
    (b) => b.textContent === text
  ) as HTMLButtonElement;

const day = (label: string) =>
  section().querySelector(
    `input[type='checkbox'][aria-label='${label}']`
  ) as HTMLInputElement;

// React tracks the value, so set it the way the browser does
const setValue = async (element: HTMLInputElement | HTMLSelectElement, value: string) => {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
  await act(async () => {
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
};

const click = async (element: HTMLElement) => {
  await act(async () => {
    element.click();
  });
};

beforeEach(() => {
  current.mockReset();
  update.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  BrowserNotifications.setPausedUntil(null);
});

it("converts between minutes and time inputs, 00:00 ending the day", () => {
  expect(minuteToTime(0)).toBe("00:00");
  expect(minuteToTime(1440)).toBe("00:00");
  expect(minuteToTime(22 * 60 + 30)).toBe("22:30");
  expect(timeToMinute("08:05")).toBe(485);
  expect(timeToMinute("")).toBeNull();
  expect(endTimeToMinute("00:00")).toBe(1440);
  expect(hasNotificationSchedule(me)).toBe(false);
  expect(hasNotificationSchedule({ ...me, notification_schedule_days: 31 })).toBe(true);
  expect(hasNotificationSchedule({})).toBe(false);
});

it("starts on every day, all day, and saves weekdays 09:00–18:00", async () => {
  current.mockResolvedValue({ user: me });
  await render();

  expect(select().value).toBe("every_day");
  expect(input("notification_schedule_start").value).toBe("00:00");
  expect(input("notification_schedule_end").value).toBe("00:00");
  expect(section().textContent).toContain("Times are in Europe/Berlin.");
  expect(button("Save schedule").disabled).toBe(true);

  await setValue(select(), "weekdays");
  await setValue(input("notification_schedule_start"), "09:00");
  await setValue(input("notification_schedule_end"), "18:00");
  expect(day("Monday")).toBeNull();

  const saved = {
    ...me,
    notification_schedule_days: 31,
    notification_schedule_start_minute: 540,
    notification_schedule_end_minute: 1080,
  };
  update.mockResolvedValue({ success: true, user: saved });
  await click(button("Save schedule"));

  expect(update).toHaveBeenCalledWith({
    notification_schedule_days: 31,
    notification_schedule_start_minute: 540,
    notification_schedule_end_minute: 1080,
    notification_schedule_hours: [],
  });
  expect(input("notification_schedule_start").step).toBe("900");
  expect(select().value).toBe("weekdays");
  expect(button("Save schedule").disabled).toBe(true);
});

it("picks custom days, and needs at least one", async () => {
  current.mockResolvedValue({
    user: { ...me, notification_schedule_days: 31 },
  });
  await render();

  await setValue(select(), "custom");
  expect(day("Monday").checked).toBe(true);
  expect(day("Saturday").checked).toBe(false);

  await click(day("Saturday"));
  for (const name of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) {
    await click(day(name));
  }
  // Saturday only
  expect(day("Saturday").checked).toBe(true);
  update.mockResolvedValue({ success: true, user: { ...me, notification_schedule_days: 32 } });
  await click(button("Save schedule"));
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({ notification_schedule_days: 32 })
  );

  await click(day("Saturday"));
  expect(section().textContent).toContain("Choose at least one day.");
  expect(button("Save schedule").disabled).toBe(true);
});

it("Custom gives each day its own hours, and loads them back", async () => {
  current.mockResolvedValue({
    user: {
      ...me,
      notification_schedule_days: 31,
      notification_schedule_start_minute: 540,
      notification_schedule_end_minute: 1080,
    },
  });
  await render();

  await setValue(select(), "custom");
  // Every row starts at the form's hours; days off can't be edited
  expect(input("notification_schedule_start_4").value).toBe("09:00");
  expect(input("notification_schedule_end_4").value).toBe("18:00");
  expect(input("notification_schedule_start_5").disabled).toBe(true);
  expect(input("notification_schedule_start")).toBeNull();
  expect(input("notification_schedule_start_4").step).toBe("900");
  // Same windows as saved, nothing to save yet
  expect(button("Save schedule").disabled).toBe(true);

  // Friday until 13:00; Sunday overnight 22:00–06:00
  await setValue(input("notification_schedule_end_4"), "13:00");
  await click(day("Sunday"));
  await setValue(input("notification_schedule_start_6"), "22:00");
  await setValue(input("notification_schedule_end_6"), "06:00");
  expect(
    section().querySelector("[data-schedule-day='6']")?.textContent
  ).toContain("(next day)");

  const hours = [
    { day: 0, start_minute: 540, end_minute: 1080 },
    { day: 1, start_minute: 540, end_minute: 1080 },
    { day: 2, start_minute: 540, end_minute: 1080 },
    { day: 3, start_minute: 540, end_minute: 1080 },
    { day: 4, start_minute: 540, end_minute: 780 },
    { day: 6, start_minute: 1320, end_minute: 360 },
  ];
  const saved = {
    ...me,
    notification_schedule_days: 0b1011111,
    notification_schedule_start_minute: 540,
    notification_schedule_end_minute: 1080,
    notification_schedule_hours: hours,
  };
  update.mockResolvedValue({ success: true, user: saved });
  await click(button("Save schedule"));
  expect(update).toHaveBeenCalledWith({
    notification_schedule_days: 0b1011111,
    notification_schedule_start_minute: 540,
    notification_schedule_end_minute: 1080,
    notification_schedule_hours: hours,
  });
  expect(button("Save schedule").disabled).toBe(true);
  expect(hasNotificationSchedule(saved)).toBe(true);

  // A fresh load opens on Custom with the saved rows
  act(() => root.unmount());
  root = createRoot(container);
  current.mockResolvedValue({ user: saved });
  await render();
  expect(select().value).toBe("custom");
  expect(input("notification_schedule_end_4").value).toBe("13:00");
  expect(input("notification_schedule_start_6").value).toBe("22:00");
  expect(day("Saturday").checked).toBe(false);

  // An empty day is refused, naming it
  await setValue(input("notification_schedule_end_6"), "22:00");
  expect(section().textContent).toContain(
    "The start and end times for Sunday can't be the same."
  );
  expect(button("Save schedule").disabled).toBe(true);
});

it("shows an overnight window and refuses an empty one", async () => {
  current.mockResolvedValue({ user: me });
  await render();

  await setValue(input("notification_schedule_start"), "22:00");
  await setValue(input("notification_schedule_end"), "08:00");
  expect(
    section().querySelector("[data-testid='notification-schedule-overnight']")
      ?.textContent
  ).toBe("Overnight: from 22:00 until 08:00 the next day.");

  update.mockResolvedValue({ success: true, user: me });
  await click(button("Save schedule"));
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({
      notification_schedule_start_minute: 1320,
      notification_schedule_end_minute: 480,
    })
  );

  await setValue(input("notification_schedule_start"), "08:00");
  expect(section().textContent).toContain("The start and end times can't be the same.");
});

it("asks for a time zone first and keeps the form disabled", async () => {
  current.mockResolvedValue({ user: { ...me, time_zone: null } });
  // AuthContext saves the browser's zone; the server refuses it here
  update.mockRejectedValue(new Error("refused"));
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await render();

  const note = section().querySelector(
    "[data-testid='notification-schedule-time-zone-missing']"
  );
  expect(note?.textContent).toContain("Set your time zone first");
  expect(note?.querySelector("a")?.getAttribute("href")).toBe("/user/settings/about");
  expect((section().querySelector("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
});

it("a pause from the schedule shows until when, without Resume", async () => {
  const pausedUntil = new Date(Date.now() + 8 * 60 * 60_000);
  current.mockResolvedValue({
    user: {
      ...me,
      notification_schedule_start_minute: 540,
      notification_schedule_end_minute: 1080,
      notifications_paused_until: pausedUntil.toISOString(),
      notifications_paused_by_schedule: true,
    },
  });
  await render();

  const status = container.querySelector(
    "section[aria-labelledby='pause-notifications-heading'] [role='status']"
  );
  expect(status?.textContent).toContain("Notifications paused until");
  expect(status?.textContent).toContain("by your notification schedule");
  expect(button("Resume")).toBeUndefined();
  expect(BrowserNotifications.isPaused()).toBe(true);
});

it("asks the server again when the window closes", async () => {
  jest.useFakeTimers();
  try {
    const closesAt = new Date(Date.now() + 60 * 60_000);
    const pausedUntil = new Date(Date.now() + 14 * 60 * 60_000);
    const scheduled = {
      ...me,
      notification_schedule_start_minute: 540,
      notification_schedule_end_minute: 1080,
      notification_schedule_closes_at: closesAt.toISOString(),
    };
    current.mockResolvedValueOnce({ user: scheduled });
    await render();
    expect(current).toHaveBeenCalledTimes(1);
    expect(BrowserNotifications.isPaused()).toBe(false);

    current.mockResolvedValueOnce({
      user: {
        ...scheduled,
        notification_schedule_closes_at: null,
        notifications_paused_until: pausedUntil.toISOString(),
        notifications_paused_by_schedule: true,
      },
    });
    await act(async () => {
      jest.advanceTimersByTime(60 * 60_000 + 1000);
    });

    expect(current).toHaveBeenCalledTimes(2);
    expect(BrowserNotifications.isPaused(new Date(Date.now() + 1000))).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
