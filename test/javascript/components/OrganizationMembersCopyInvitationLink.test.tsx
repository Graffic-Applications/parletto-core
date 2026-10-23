/**
 * PCORE-156: without SMTP, each pending invitation row has "Copy link", so the
 * owner can share the sign-up link after the invite toast is gone.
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
  organizationsService: { getMembers: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Owner" } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getMembersMock = organizationsService.getMembers as jest.Mock;
const signupUrl = "http://localhost/signup?invitation_token=abc123";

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
    await render([invitation({ signup_url: signupUrl })]);

    await act(async () => copyButton()!.click());

    expect(writeText).toHaveBeenCalledWith(signupUrl);
    expect(toast.success).toHaveBeenCalledWith("Invitation link copied");
  });

  it("shows the link to copy by hand when the clipboard is unavailable", async () => {
    writeText.mockRejectedValue(new Error("insecure context"));
    await render([invitation({ signup_url: signupUrl })]);

    await act(async () => copyButton()!.click());

    expect(toast.warning).toHaveBeenCalledWith(
      `Copy this invitation link: ${signupUrl}`,
      expect.objectContaining({ duration: Infinity })
    );
  });

  it("has no Copy link when the API sends no sign-up link (email configured)", async () => {
    await render([invitation()]);

    expect(container.textContent).toContain("invitee@example.com");
    expect(copyButton()).toBeUndefined();
  });
});
