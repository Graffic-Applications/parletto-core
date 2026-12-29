/**
 * Settings → Notifications: "Play a sound for notifications" (PCORE-846),
 * ticked unless turned off, saved when changed, with a Preview button that
 * plays the chime. The apps play the system sound with their push, so it
 * isn't offered there.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../../../app/javascript/react/contexts/AuthContext";
import { UserSettingsNotificationsPage } from "../../../app/javascript/react/components/pages/UserSettingsNotificationsPage";
import { usersService } from "../../../app/javascript/react/lib/services/users";
import { playNotificationSound } from "../../../app/javascript/react/lib/utils/notificationSound";

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { current: jest.fn(), update: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/assetAuth", () => ({
  assetAuthService: { issueAssetCookie: jest.fn().mockResolvedValue(false) },
}));

jest.mock("../../../app/javascript/react/lib/utils/notificationSound", () => ({
  playNotificationSound: jest.fn(),
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const me = {
  id: 1,
  name: "Me",
  email: "me@example.com",
  created_at: "2026-11-19T10:00:00Z",
  updated_at: "2026-11-19T10:00:00Z",
};

const current = usersService.current as jest.Mock;
const update = usersService.update as jest.Mock;
const originalUserAgent = navigator.userAgent;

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

const checkbox = () =>
  container.querySelector("#user_notification_sound") as HTMLInputElement | null;
const preview = () =>
  Array.from(container.querySelectorAll("button")).find(
    (button) => button.textContent === "Preview"
  );

beforeEach(() => {
  current.mockReset();
  update.mockReset().mockResolvedValue({});
  (playNotificationSound as jest.Mock).mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: originalUserAgent,
  });
});

it("is ticked by default and saves turning it off", async () => {
  current.mockResolvedValue({ user: { ...me, notification_sound: true } });
  await render();

  expect(checkbox()?.checked).toBe(true);
  expect(container.textContent).toContain("Play a sound for notifications");

  current.mockResolvedValue({ user: { ...me, notification_sound: false } });
  await act(async () => {
    checkbox()!.click();
  });

  expect(update).toHaveBeenCalledWith({ notification_sound: false });
  expect(checkbox()?.checked).toBe(false);
});

it("is unticked when turned off, and Preview plays the chime", async () => {
  current.mockResolvedValue({ user: { ...me, notification_sound: false } });
  await render();

  expect(checkbox()?.checked).toBe(false);
  act(() => preview()!.click());
  expect(playNotificationSound).toHaveBeenCalledTimes(1);
});

it("isn't offered inside the app", async () => {
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: `${originalUserAgent} ParlettoApp/1.4.0`,
  });
  current.mockResolvedValue({ user: me });
  await render();

  expect(checkbox()).toBeNull();
  expect(preview()).toBeUndefined();
});
