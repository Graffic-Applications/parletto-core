/**
 * PCORE-220: while notifications are paused, BrowserNotifications shows
 * none. Once the pause runs out, or is cleared, they show again.
 */
import { BrowserNotifications } from "../../../app/javascript/react/lib/utils/browserNotifications";

const NotificationMock = global.Notification as unknown as jest.Mock;

describe("BrowserNotifications pause", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-10-28T15:00:00Z"));
    NotificationMock.mockClear();
  });

  afterEach(() => {
    BrowserNotifications.setPausedUntil(null);
    jest.useRealTimers();
  });

  it("does not create a Notification while paused, and does after the pause expires", () => {
    BrowserNotifications.setPausedUntil("2026-10-28T15:30:00Z");

    expect(BrowserNotifications.isPaused()).toBe(true);
    expect(BrowserNotifications.showNotification("Ana", { body: "Hi" })).toBeNull();
    expect(NotificationMock).not.toHaveBeenCalled();

    jest.setSystemTime(new Date("2026-10-28T15:30:01Z"));

    expect(BrowserNotifications.isPaused()).toBe(false);
    expect(BrowserNotifications.showNotification("Ana", { body: "Hi" })).not.toBeNull();
    expect(NotificationMock).toHaveBeenCalledWith("Ana", expect.objectContaining({ body: "Hi" }));
  });

  it("shows notifications again once resumed", () => {
    BrowserNotifications.setPausedUntil(new Date("2026-10-28T17:00:00Z"));
    BrowserNotifications.showNotification("Ana");
    expect(NotificationMock).not.toHaveBeenCalled();

    BrowserNotifications.setPausedUntil(null);
    BrowserNotifications.showNotification("Ana");
    expect(NotificationMock).toHaveBeenCalledTimes(1);
  });
});
