/**
 * PCORE-220: pause notifications from Settings → Notifications for 30
 * minutes, 1 hour, 2 hours or until tomorrow at 9 AM. While paused the page
 * says until when, with Resume, and BrowserNotifications stays quiet.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../../../app/javascript/react/contexts/AuthContext";
import { UserSettingsNotificationsPage } from "../../../app/javascript/react/components/pages/UserSettingsNotificationsPage";
import { usersService } from "../../../app/javascript/react/lib/services/users";
import { BrowserNotifications } from "../../../app/javascript/react/lib/utils/browserNotifications";
import {
  NOTIFICATION_PAUSE_PRESETS,
  formatNotificationsPausedUntil,
} from "../../../app/javascript/react/lib/utils/notificationPausePresets";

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

const button = (text: string) =>
  Array.from(container.querySelectorAll("button")).find(
    (b) => b.textContent === text
  ) as HTMLButtonElement;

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

it("offers 30 minutes, 1 hour, 2 hours and tomorrow at 9 AM", () => {
  const now = new Date(2026, 9, 28, 15, 0);
  expect(
    NOTIFICATION_PAUSE_PRESETS.map((preset) => [preset.label, preset.until(now)])
  ).toEqual([
    ["30 minutes", new Date(2026, 9, 28, 15, 30)],
    ["1 hour", new Date(2026, 9, 28, 16, 0)],
    ["2 hours", new Date(2026, 9, 28, 17, 0)],
    ["Until tomorrow at 9 AM", new Date(2026, 9, 29, 9, 0)],
  ]);
});

it("pauses for an hour, shows until when, and resumes", async () => {
  current.mockResolvedValue({ user: me });
  await render();
  expect(container.textContent).not.toContain("Notifications paused until");
  expect(BrowserNotifications.isPaused()).toBe(false);

  const pausedUntil = new Date(Date.now() + 60 * 60_000);
  update.mockResolvedValue({
    success: true,
    user: { ...me, notifications_paused_until: pausedUntil.toISOString() },
  });
  await act(async () => button("1 hour").click());

  const sent = new Date(update.mock.calls[0][0].notifications_paused_until);
  expect(Math.abs(sent.getTime() - pausedUntil.getTime())).toBeLessThan(5000);
  expect(container.textContent).toContain(
    formatNotificationsPausedUntil(pausedUntil)
  );
  expect(BrowserNotifications.isPaused()).toBe(true);

  update.mockResolvedValue({
    success: true,
    user: { ...me, notifications_paused_until: null },
  });
  await act(async () => button("Resume").click());

  expect(update).toHaveBeenLastCalledWith({ notifications_paused_until: null });
  expect(container.textContent).not.toContain("Notifications paused until");
  expect(button("30 minutes")).toBeDefined();
  expect(BrowserNotifications.isPaused()).toBe(false);
});

it("drops the indicator once the pause runs out", async () => {
  jest.useFakeTimers();
  try {
    const pausedUntil = new Date(Date.now() + 30 * 60_000);
    current.mockResolvedValue({
      user: { ...me, notifications_paused_until: pausedUntil.toISOString() },
    });
    await render();
    expect(container.textContent).toContain("Notifications paused until");

    await act(async () => {
      jest.advanceTimersByTime(30 * 60_000 + 1000);
    });
    expect(container.textContent).not.toContain("Notifications paused until");
    expect(BrowserNotifications.isPaused()).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});
