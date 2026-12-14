/**
 * Message timestamps: today, yesterday, a date this year, and the year
 * too for anything from an earlier calendar year (imported history).
 * Dates are built in local time, as the helper formats in local time.
 */
import { formatMessageTime } from "../../../app/javascript/react/lib/utils/dateFormatting";

const at = (...parts: [number, number, number, number, number]) =>
  new Date(...parts).toISOString();

describe("formatMessageTime", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 14, 18, 20));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("says today for today", () => {
    expect(formatMessageTime(at(2026, 11, 14, 9, 5))).toBe("today at 9:05 AM");
  });

  it("says yesterday for yesterday", () => {
    expect(formatMessageTime(at(2026, 11, 13, 15, 45))).toBe(
      "yesterday at 3:45 PM",
    );
  });

  it("leaves the year off earlier this year", () => {
    expect(formatMessageTime(at(2026, 0, 1, 0, 0))).toBe("Jan 1 at 12:00 AM");
    expect(formatMessageTime(at(2026, 2, 4, 15, 45))).toBe("Mar 4 at 3:45 PM");
  });

  it("shows the year for last year, even under a year ago", () => {
    expect(formatMessageTime(at(2025, 11, 31, 23, 59))).toBe(
      "Dec 31, 2025 at 11:59 PM",
    );
    expect(formatMessageTime(at(2025, 11, 3, 10, 0))).toBe(
      "Dec 3, 2025 at 10:00 AM",
    );
  });

  it("shows the year for several years ago", () => {
    expect(formatMessageTime(at(2023, 2, 4, 15, 45))).toBe(
      "Mar 4, 2023 at 3:45 PM",
    );
  });

  it("says yesterday across New Year, not last year's date", () => {
    jest.setSystemTime(new Date(2027, 0, 1, 8, 0));
    expect(formatMessageTime(at(2026, 11, 31, 22, 0))).toBe(
      "yesterday at 10:00 PM",
    );
    expect(formatMessageTime(at(2026, 11, 30, 22, 0))).toBe(
      "Dec 30, 2026 at 10:00 PM",
    );
  });
});
