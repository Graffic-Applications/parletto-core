/**
 * Settings → Notifications: "Include a preview of the message in each
 * notification" (PCORE-976), ticked unless turned off and saved when
 * changed. It covers the apps' push too, so the app shows it as well.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { AuthProvider } from "../../../app/javascript/react/contexts/AuthContext";
import { UserSettingsNotificationsPage } from "../../../app/javascript/react/components/pages/UserSettingsNotificationsPage";
import { usersService } from "../../../app/javascript/react/lib/services/users";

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
  container.querySelector("#user_notification_previews") as HTMLInputElement | null;

beforeEach(() => {
  current.mockReset();
  update.mockReset().mockResolvedValue({});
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
  current.mockResolvedValue({ user: { ...me, notification_previews: true } });
  await render();

  expect(checkbox()?.checked).toBe(true);
  expect(container.textContent).toContain(
    "Include a preview of the message in each notification"
  );

  current.mockResolvedValue({ user: { ...me, notification_previews: false } });
  await act(async () => {
    checkbox()!.click();
  });

  expect(update).toHaveBeenCalledWith({ notification_previews: false });
  expect(checkbox()?.checked).toBe(false);
});

it("is unticked when turned off and saves turning it back on", async () => {
  current.mockResolvedValue({ user: { ...me, notification_previews: false } });
  await render();

  expect(checkbox()?.checked).toBe(false);
  current.mockResolvedValue({ user: { ...me, notification_previews: true } });
  await act(async () => {
    checkbox()!.click();
  });

  expect(update).toHaveBeenCalledWith({ notification_previews: true });
  expect(checkbox()?.checked).toBe(true);
});

it("is offered inside the app, whose push it covers", async () => {
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: `${originalUserAgent} ParlettoApp/1.4.0`,
  });
  current.mockResolvedValue({ user: me });
  await render();

  expect(checkbox()?.checked).toBe(true);
});
