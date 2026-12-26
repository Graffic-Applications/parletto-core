/**
 * Without SMTP, each pending invitation row has "Copy link", so the
 * owner can share the sign-up link after the invite notice is gone.
 *
 * When an invitation is not emailed, how to share it is shown in
 * the page rather than in a toast that stays open over the new row's Copy
 * link and Rescind buttons.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "sonner";
import { OrganizationSettingsMembersPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsMembersPage";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { getMembers: jest.fn(), inviteMember: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/joinLinks", () => ({
  joinLinksService: { list: jest.fn().mockResolvedValue({ success: true, join_links: [] }) },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Owner" } }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: jest.fn(),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getMembersMock = organizationsService.getMembers as jest.Mock;
const inviteMemberMock = organizationsService.inviteMember as jest.Mock;
const invitationUrl = "http://localhost/invitations/abc123";

const invitation = (overrides = {}) => ({
  id: 5,
  email: "invitee@example.com",
  invited_by_name: "Owner",
  created_at: "2026-10-22T10:00:00Z",
  expires_at: "2026-10-29T10:00:00Z",
  ...overrides,
});

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("pending invitation Copy link", () => {
  let container: HTMLDivElement;
  let root: Root;
  const writeText = jest.fn();

  const render = async (pending: object[]) => {
    getMembersMock.mockResolvedValue({
      members: [{ id: 1, name: "Owner", email: "owner@example.com", photo_url: null, role: "owner", joined_at: "2026-10-01T10:00:00Z" }],
      pending_invitations: pending,
      expired_invitations: [],
    });
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/settings/members"]}>
          <Routes>
            <Route path="/organizations/:organizationId/settings/members" element={<OrganizationSettingsMembersPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  const copyButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Copy link");

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    Object.values(toast).forEach((fn) => (fn as jest.Mock).mockReset());
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("copies the invitation's sign-up link", async () => {
    await render([invitation({ signup_url: invitationUrl })]);

    await act(async () => copyButton()!.click());

    expect(writeText).toHaveBeenCalledWith(invitationUrl);
    expect(toast.success).toHaveBeenCalledWith("Invitation link copied");
  });

  it("copies the link where the clipboard API is denied, as in Android's web view", async () => {
    writeText.mockRejectedValue(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    let copied: string | undefined;
    const execCommand = jest.fn(() => {
      copied = document.querySelector("textarea")?.value;
      return true;
    });
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    try {
      await render([invitation({ signup_url: invitationUrl })]);

      await act(async () => copyButton()!.click());

      expect(copied).toBe(invitationUrl);
      expect(toast.success).toHaveBeenCalledWith("Invitation link copied");
      expect(container.querySelector("[role=status]")).toBeNull();
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }
  });

  it("shows the link to copy by hand when the clipboard is unavailable", async () => {
    writeText.mockRejectedValue(new Error("insecure context"));
    await render([invitation({ signup_url: invitationUrl })]);

    await act(async () => copyButton()!.click());

    expect(container.querySelector("[role=status]")!.textContent).toContain(
      `Copy this invitation link: ${invitationUrl}`
    );
    expect(toast.warning).not.toHaveBeenCalled();
  });

  describe("after Send Invitation", () => {
    const notEmailed = `Email is not configured on this server. No invitation email was sent. Ask invitee@example.com to sign up at ${invitationUrl} (or log in) with that email address to join.`;

    const invite = async (response: object) => {
      await render([]);
      inviteMemberMock.mockResolvedValue(response);
      getMembersMock.mockResolvedValue({
        members: [{ id: 1, name: "Owner", email: "owner@example.com", photo_url: null, role: "owner", joined_at: "2026-10-01T10:00:00Z" }],
        pending_invitations: [invitation({ signup_url: invitationUrl })],
        expired_invitations: [],
      });
      const input = container.querySelector<HTMLInputElement>("#email")!;
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "invitee@example.com");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => {
        container.querySelector("form")!.requestSubmit();
      });
      await flush();
    };

    const notice = () => container.querySelector("[role=status]");

    it("shows how to share an invitation that was not emailed in the page, not in a toast", async () => {
      await invite({ success: true, email_sent: false, message: notEmailed });

      expect(notice()!.textContent).toContain(notEmailed);
      expect(toast.warning).not.toHaveBeenCalled();
      expect(copyButton()).toBeDefined();

      act(() => (container.querySelector("button[aria-label=Dismiss]") as HTMLButtonElement).click());
      expect(notice()).toBeNull();
    });

    it("toasts success when the invitation was emailed", async () => {
      await invite({ success: true, email_sent: true, message: "Invitation sent to invitee@example.com" });

      expect(toast.success).toHaveBeenCalledWith("Invitation sent to invitee@example.com");
      expect(notice()).toBeNull();
    });
  });

  it("has no Copy link when the API sends no sign-up link (email configured)", async () => {
    await render([invitation()]);

    expect(container.textContent).toContain("invitee@example.com");
    expect(copyButton()).toBeUndefined();
  });
});
