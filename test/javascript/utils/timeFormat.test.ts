/**
 * The time format setting (PCORE-724): Auto follows the device's
 * locale, 12-hour and 24-hour override it, and every formatter that shows
 * a time goes through it. Dates are local, as the formatters are.
 */
import {
  formatClock,
  formatHour,
  formatLocaleDateTime,
  formatTime,
  getTimeFormatPreference,
  localeUses24Hour,
  setTimeFormatPreference,
  uses24Hour,
} from "../../../app/javascript/react/lib/utils/timeFormat";
import {
  formatFullDateTime,
  formatGutterTime,
  formatLongDateTime,
  formatMessageTime,
} from "../../../app/javascript/react/lib/utils/dateFormatting";
import { formatTimeIn } from "../../../app/javascript/react/lib/utils/localTime";
import {
  REMINDER_PRESETS,
  formatReminderTime,
} from "../../../app/javascript/react/lib/utils/reminderPresets";
import { formatNotificationsPausedUntil } from "../../../app/javascript/react/lib/utils/notificationPausePresets";
import { SEND_LATER_PRESETS } from "../../../app/javascript/react/lib/utils/sendLaterPresets";

const midnight = new Date(2026, 11, 14, 0, 5);
const morning = new Date(2026, 11, 14, 9, 5);
const noon = new Date(2026, 11, 14, 12, 0);
const afternoon = new Date(2026, 11, 14, 15, 45);
const lastMinute = new Date(2026, 11, 14, 23, 59);

// Pretend the device's locale is the given one for Auto
const withDeviceLocale = (locale: string) => {
  const Original = Intl.DateTimeFormat;
  jest
    .spyOn(Intl, "DateTimeFormat")
    .mockImplementation(
      (requested?: string | string[], options?: Intl.DateTimeFormatOptions) =>
        new Original(requested ?? locale, options)
    );
};

afterEach(() => {
  setTimeFormatPreference(null);
  jest.restoreAllMocks();
});

describe("localeUses24Hour", () => {
  it("knows which locales read 24-hour time", () => {
    expect(localeUses24Hour("en-US")).toBe(false);
    expect(localeUses24Hour("en-AU")).toBe(false);
    expect(localeUses24Hour("de-DE")).toBe(true);
    expect(localeUses24Hour("fr-FR")).toBe(true);
    expect(localeUses24Hour("en-GB")).toBe(true);
    expect(localeUses24Hour("ja-JP")).toBe(true);
  });
});

describe("Auto", () => {
  it("is the default and follows a US device", () => {
    withDeviceLocale("en-US");
    expect(getTimeFormatPreference()).toBeNull();
    expect(uses24Hour()).toBe(false);
    expect(formatTime(afternoon)).toBe("3:45 PM");
  });

  it("follows a German device", () => {
    withDeviceLocale("de-DE");
    expect(uses24Hour()).toBe(true);
    expect(formatTime(afternoon)).toBe("15:45");
    expect(formatTime(midnight)).toBe("00:05");
  });

  it("treats anything but 12h or 24h as Auto", () => {
    withDeviceLocale("en-US");
    setTimeFormatPreference("24h");
    setTimeFormatPreference("36h");
    expect(getTimeFormatPreference()).toBeNull();
    expect(formatTime(afternoon)).toBe("3:45 PM");
  });
});

describe("12-hour", () => {
  beforeEach(() => {
    // On a 24-hour device, so the setting is what decides
    withDeviceLocale("de-DE");
    setTimeFormatPreference("12h");
  });

  it("formats midnight, morning, noon, afternoon and the last minute", () => {
    expect(formatTime(midnight)).toBe("12:05 AM");
    expect(formatTime(morning)).toBe("9:05 AM");
    expect(formatTime(noon)).toBe("12:00 PM");
    expect(formatTime(afternoon)).toBe("3:45 PM");
    expect(formatTime(lastMinute)).toBe("11:59 PM");
  });

  it("drops the period for the gutter", () => {
    expect(formatTime(afternoon, { withPeriod: false })).toBe("3:45");
    expect(formatClock(0, 0, { withPeriod: false })).toBe("12:00");
  });

  it("labels whole hours", () => {
    expect(formatHour(9)).toBe("9 AM");
    expect(formatHour(0)).toBe("12 AM");
    expect(formatHour(12)).toBe("12 PM");
  });

  it("uses a 12-hour clock in Intl date-and-time strings", () => {
    expect(
      formatLocaleDateTime(afternoon, { hour: "numeric", minute: "2-digit" })
    ).toMatch(/3:45\sPM/);
  });
});

describe("24-hour", () => {
  beforeEach(() => {
    // On a 12-hour device, so the setting is what decides
    withDeviceLocale("en-US");
    setTimeFormatPreference("24h");
  });

  it("formats midnight, morning, noon, afternoon and the last minute", () => {
    expect(formatTime(midnight)).toBe("00:05");
    expect(formatTime(morning)).toBe("09:05");
    expect(formatTime(noon)).toBe("12:00");
    expect(formatTime(afternoon)).toBe("15:45");
    expect(formatTime(lastMinute)).toBe("23:59");
  });

  it("has no period to drop", () => {
    expect(formatTime(afternoon, { withPeriod: false })).toBe("15:45");
  });

  it("labels whole hours", () => {
    expect(formatHour(9)).toBe("09:00");
    expect(formatHour(0)).toBe("00:00");
  });

  it("uses a 24-hour clock in Intl date-and-time strings, midnight as 00", () => {
    const text = formatLocaleDateTime(midnight, {
      hour: "numeric",
      minute: "2-digit",
    });
    expect(text).toBe("00:05");
    expect(formatLocaleDateTime(afternoon)).toContain("15:45");
    expect(formatLocaleDateTime(afternoon)).not.toMatch(/PM/);
  });
});

describe("the formatters that show times", () => {
  beforeEach(() => {
    withDeviceLocale("en-US");
    jest.useFakeTimers({ now: new Date(2026, 11, 14, 18, 0) });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("follow the setting", () => {
    const iso = afternoon.toISOString();
    expect(formatMessageTime(iso)).toBe("today at 3:45 PM");
    expect(formatGutterTime(iso)).toBe("3:45");
    expect(formatFullDateTime(iso)).toBe("Dec 14, 2026, 3:45 PM");
    expect(formatLongDateTime(iso)).toBe("December 14, 2026, 3:45 PM");
    expect(formatReminderTime(iso)).toBe("today at 3:45 PM");
    expect(formatNotificationsPausedUntil(iso)).toBe(
      "Notifications paused until 3:45 PM"
    );
    expect(REMINDER_PRESETS.at(-1)!.label).toBe("Tomorrow at 9 AM");
    expect(SEND_LATER_PRESETS.at(-1)!.label).toBe("Tomorrow at 9 AM");

    setTimeFormatPreference("24h");
    expect(formatMessageTime(iso)).toBe("today at 15:45");
    expect(formatGutterTime(iso)).toBe("15:45");
    expect(formatFullDateTime(iso)).toBe("Dec 14, 2026, 15:45");
    expect(formatLongDateTime(iso)).toBe("December 14, 2026, 15:45");
    expect(formatReminderTime(iso)).toBe("today at 15:45");
    expect(formatNotificationsPausedUntil(iso)).toBe(
      "Notifications paused until 15:45"
    );
    expect(REMINDER_PRESETS.at(-1)!.label).toBe("Tomorrow at 09:00");
    expect(SEND_LATER_PRESETS.at(-1)!.label).toBe("Tomorrow at 09:00");
  });

  it("include a profile's local time in another zone", () => {
    const instant = new Date(Date.UTC(2026, 11, 14, 14, 30));
    expect(formatTimeIn("Europe/Berlin", instant)).toBe("3:30 PM");
    setTimeFormatPreference("24h");
    expect(formatTimeIn("Europe/Berlin", instant)).toBe("15:30");
    expect(formatTimeIn("UTC", new Date(Date.UTC(2026, 11, 14, 0, 0)))).toBe(
      "00:00"
    );
  });
});
