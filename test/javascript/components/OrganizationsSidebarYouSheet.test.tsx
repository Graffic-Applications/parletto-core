/**
 * PCORE-755: on a phone the avatar opens the You sheet (status, pause
 * notifications, away, Preferences) instead of going straight to Settings.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { OrganizationsSidebar } from "../../../app/javascript/react/components/layout/OrganizationsSidebar";
import { NOTIFICATION_PAUSE_PRESETS } from "../../../app/javascript/react/lib/utils/notificationPausePresets";

let mockUser: Record<string, unknown> | null = null;
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

const mockOrganization = { id: 1, name: "Alpha" };
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({
    currentOrganization: mockOrganization,
    organizations: [mockOrganization],
    switchOrganization: jest.fn(),
  }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ organizationCounts: {} }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useInbox", () => ({
  useInbox: () => ({ notifications: [], unreadCount: 0 }),
}));
jest.mock("../../../app/javascript/react/lib/hooks/useActivityCount", () => ({
  useActivityCount: () => ({ total: 0 }),
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: {
    show: jest.fn().mockResolvedValue({ organization: { user_role: "member" } }),
  },
}));

const mockPause = jest.fn();
const mockResume = jest.fn();
let mockPausedUntil: Date | null = null;
let mockPausedBySchedule = false;
jest.mock("../../../app/javascript/react/lib/hooks/useNotificationsPause", () => ({
  useNotificationsPause: () => ({
    pausedUntil: mockPausedUntil,
    pausedBySchedule: mockPausedBySchedule,
    pause: mockPause,
    resume: mockResume,
    saving: false,
  }),
}));

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const CurrentPath: React.FC = () => {
  const location = useLocation();
  return <div data-testid="path">{location.pathname + location.hash}</div>;
};

describe("OrganizationsSidebar: the phone's You sheet", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockUser = { id: 2, name: "Ada Lovelace" };
    mockPausedUntil = null;
    mockPausedBySchedule = false;
    mockPause.mockReset();
    mockResume.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  const render = async (
    props: React.ComponentProps<typeof OrganizationsSidebar> = {},
  ) => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/1"]}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  <OrganizationsSidebar {...props} />
                  <CurrentPath />
                </>
              }
            />
          </Routes>
        </MemoryRouter>,
      );
    });
  };

  const sheet = () => document.querySelector<HTMLElement>("[data-you-sheet]");
  const path = () => container.querySelector("[data-testid='path']")!.textContent;
  const button = (label: string) =>
    Array.from(sheet()!.querySelectorAll<HTMLElement>("button, a")).find(
      (el) => el.textContent?.trim() === label,
    )!;

  const openSheet = async () => {
    const avatar = container.querySelector<HTMLButtonElement>(
      "[data-mobile-org-menu] button[data-you-button]",
    )!;
    expect(avatar.getAttribute("aria-label")).toBe("You");
    await act(async () => {
      avatar.click();
      jest.advanceTimersByTime(20);
    });
  };

  const closeAnimation = async () => {
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
  };

  it("opens the sheet from the avatar instead of linking to Settings", async () => {
    await render();
    expect(
      container.querySelector("[data-mobile-org-menu] a[href='/user/settings']"),
    ).toBeNull();
    expect(sheet()).toBeNull();

    await openSheet();
    expect(sheet()!.getAttribute("role")).toBe("dialog");
    expect(sheet()!.textContent).toContain("Ada Lovelace");
    expect(sheet()!.textContent).toContain("Set a status");
    expect(sheet()!.textContent).toContain("Pause notifications");
    expect(path()).toBe("/organizations/1");
  });

  it("shows the current status and links to edit it", async () => {
    mockUser = {
      id: 2,
      name: "Ada Lovelace",
      status_emoji: "📅",
      status_text: "In a meeting",
      status_expires_at: null,
    };
    await render();
    await openSheet();

    const status = sheet()!.querySelector<HTMLAnchorElement>("[data-you-sheet-status]")!;
    expect(status.textContent).toContain("📅");
    expect(status.textContent).toContain("In a meeting");
    expect(status.getAttribute("href")).toBe("/user/settings/about#status");
    await act(async () => status.click());
    expect(path()).toBe("/user/settings/about#status");
    await closeAnimation();
    expect(sheet()).toBeNull();
  });

  it("pauses notifications with the settings page's presets", async () => {
    await render();
    await openSheet();

    expect(sheet()!.querySelector("[data-pause-presets]")).toBeNull();
    await act(async () => button("Pause notifications").click());
    const presets = Array.from(
      sheet()!.querySelectorAll<HTMLButtonElement>("[data-pause-presets] button"),
    );
    expect(presets.map((p) => p.textContent)).toEqual(
      NOTIFICATION_PAUSE_PRESETS.map((p) => p.label),
    );

    const before = Date.now();
    await act(async () => presets[1].click());
    expect(mockPause).toHaveBeenCalledTimes(1);
    const until = mockPause.mock.calls[0][0] as Date;
    expect(until.getTime() - before).toBeGreaterThanOrEqual(60 * 60 * 1000 - 1000);
    expect(until.getTime() - before).toBeLessThanOrEqual(60 * 60 * 1000 + 1000);
    await closeAnimation();
    expect(sheet()).toBeNull();
  });

  it("offers Resume while paused, and keeps the moon on the avatar", async () => {
    mockPausedUntil = new Date(Date.now() + 60 * 60 * 1000);
    await render();
    expect(
      container.querySelector("[data-you-button] [data-do-not-disturb]"),
    ).not.toBeNull();

    await openSheet();
    expect(sheet()!.textContent).toContain("Notifications paused until");
    expect(sheet()!.textContent).not.toContain("Pause notifications");
    await act(async () => button("Resume").click());
    expect(mockResume).toHaveBeenCalledTimes(1);
  });

  it("links to the schedule while the schedule paused notifications", async () => {
    mockPausedUntil = new Date(Date.now() + 60 * 60 * 1000);
    mockPausedBySchedule = true;
    await render();
    await openSheet();

    expect(sheet()!.textContent).toContain("paused by your schedule");
    expect(
      Array.from(sheet()!.querySelectorAll("button")).some(
        (b) => b.textContent === "Resume",
      ),
    ).toBe(false);
    expect(button("Schedule").getAttribute("href")).toBe(
      "/user/settings/notifications",
    );
  });

  it("sets you away and opens Preferences", async () => {
    const onToggle = jest.fn();
    await render({ manualAway: { away: false, onToggle } });
    await openSheet();

    await act(async () => button("Set yourself as away").click());
    expect(onToggle).toHaveBeenCalledTimes(1);
    await closeAnimation();
    expect(sheet()).toBeNull();

    await openSheet();
    expect(button("Preferences").getAttribute("href")).toBe("/user/settings");
    await act(async () => button("Preferences").click());
    expect(path()).toBe("/user/settings");
  });

  it("closes on Escape", async () => {
    await render();
    await openSheet();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    await closeAnimation();
    expect(sheet()).toBeNull();
  });
});
