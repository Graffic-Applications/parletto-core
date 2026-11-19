/**
 * Settings → Notifications: without SMTP on the server the away email is
 * never sent, so its checkbox is disabled and says why instead of claiming
 * "You'll get an email" (PCORE-510).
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
  away_digest_enabled: true,
  created_at: "2026-11-19T10:00:00Z",
  updated_at: "2026-11-19T10:00:00Z",
};

const current = usersService.current as jest.Mock;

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
  container.querySelector("#user_away_digest_enabled") as HTMLInputElement;
const notice = () =>
  container.querySelector("[data-testid='away-digest-mail-off']");

beforeEach(() => {
  current.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("disables the away email and says email is not configured", async () => {
  current.mockResolvedValue({ user: { ...me, mail_configured: false } });
  await render();

  expect(checkbox().disabled).toBe(true);
  expect(notice()?.textContent).toMatch(
    /Email is not configured on this server, so these emails are\s+not sent/
  );
});

it("leaves the away email alone when email is configured", async () => {
  current.mockResolvedValue({ user: { ...me, mail_configured: true } });
  await render();

  expect(checkbox().disabled).toBe(false);
  expect(notice()).toBeNull();
});
