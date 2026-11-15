/**
 * Settings → Notifications inside the iOS and Android apps (the user agent
 * carries ParlettoApp/, docs/mobile.md). Their web views have neither
 * browser notifications nor Web Push, so the page offers native push
 * (NativePushSection) instead of "Enable Browser Notifications" and the Web
 * Push switch; an app without the push plugin is asked to update. Pause
 * notifications still shows. In a browser both sections are there.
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

jest.mock("../../../app/javascript/react/lib/services/pushSubscriptions", () => ({
  pushSubscriptionsService: {
    vapidPublicKey: jest.fn(),
    subscribe: jest.fn(),
    unsubscribe: jest.fn(),
    sendTest: jest.fn(),
  },
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const APP_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 16; Pixel 9 Pro; wv) AppleWebKit/537.36 Chrome/133.0 Mobile Safari/537.36 ParlettoApp/0.1";
const WEB_PUSH_LABEL = "Notify me on this device when Parletto is closed";

const me = {
  id: 1,
  name: "Me",
  email: "me@example.com",
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
};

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

const headings = () =>
  Array.from(container.querySelectorAll("h3")).map((h) => h.textContent);

beforeEach(() => {
  (usersService.current as jest.Mock).mockResolvedValue({ user: me });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  jest.restoreAllMocks();
});

it("hides browser notifications and Web Push inside the app", async () => {
  jest.spyOn(navigator, "userAgent", "get").mockReturnValue(APP_USER_AGENT);
  await render();

  expect(headings()).toContain("Notifications on this device");
  expect(container.textContent).toContain(
    "Update the Parletto app to get notifications on this device."
  );
  expect(headings()).not.toContain("Browser Notifications");
  expect(container.textContent).not.toContain("Enable notifications in");
  expect(container.textContent).not.toContain(WEB_PUSH_LABEL);
  expect(container.querySelector('[role="switch"]')).toBeNull();
  expect(headings()).toContain("Pause notifications");
});

it("shows browser notifications and Web Push in a browser", async () => {
  await render();

  expect(headings()).toContain("Browser Notifications");
  expect(container.textContent).toContain(WEB_PUSH_LABEL);
  expect(headings()).not.toContain("Notifications on this device");
  expect(headings()).toContain("Pause notifications");
});
