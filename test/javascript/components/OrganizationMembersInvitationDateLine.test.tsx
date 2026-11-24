/**
 * An invitation row says "Sent" only when the email went out. Without SMTP,
 * or when delivery failed, it says the invitation was created and not
 * emailed, and points owners at Copy link.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsMembersPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsMembersPage";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";
import { formatLongDateTime } from "../../../app/javascript/react/lib/utils/dateFormatting";
import { useNotificationSubscription } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { getMembers: jest.fn() },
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
const createdAt = "2026-11-19T14:58:00Z";
const date = formatLongDateTime(createdAt);

const invitation = (overrides = {}) => ({
  id: 5,
  email: "ben@example.com",
  role: "member",
  channel_names: [],
  invited_by_name: "Owner",
  created_at: createdAt,
  expires_at: "2026-11-26T14:58:00Z",
  ...overrides,
});

describe("invitation date line", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (pending: object[], expired: object[] = []) => {
    getMembersMock.mockResolvedValue({
      members: [{ id: 1, name: "Owner", email: "owner@example.com", photo_url: null, role: "owner", joined_at: "2026-10-01T10:00:00Z" }],
      pending_invitations: pending,
      expired_invitations: expired,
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
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("says Sent when the invitation was emailed", async () => {
    await render([invitation({ emailed: true, signup_url: "http://localhost/signup?invitation_token=abc" })]);

    expect(container.textContent).toContain(`Sent ${date}`);
  });

  it("says not emailed and points at Copy link when the invitation was made without SMTP", async () => {
    await render([invitation({ emailed: false, signup_url: "http://localhost/signup?invitation_token=abc" })]);

    expect(container.textContent).toContain(`Created ${date}, not emailed: copy the link`);
    expect(container.textContent).not.toContain("Sent ");
  });

  it("says not emailed without pointing at a link the row does not have", async () => {
    await render([], [invitation({ emailed: false })]);

    expect(container.textContent).toContain(`Created ${date}, not emailed`);
    expect(container.textContent).not.toContain("copy the link");
    expect(container.textContent).not.toContain("Sent ");
  });

  // PCORE-528: someone joined, so the list is fetched again without a reload
  it("refetches on members_changed for this organization only", async () => {
    await render([invitation({ emailed: true })]);
    expect(container.textContent).toContain("ben@example.com");
    const handler = (useNotificationSubscription as jest.Mock).mock.calls.at(-1)![0] as (data: NotificationData) => void;
    const calls = getMembersMock.mock.calls.length;

    getMembersMock.mockResolvedValue({
      members: [
        { id: 1, name: "Owner", email: "owner@example.com", photo_url: null, role: "owner", joined_at: "2026-10-01T10:00:00Z" },
        { id: 2, name: "Ben", email: "ben@example.com", photo_url: null, role: "member", joined_at: "2026-11-23T10:00:00Z" },
      ],
      pending_invitations: [],
      expired_invitations: [],
    });
    await act(async () => {
      handler({ type: "members_changed", organization_id: 8 });
      handler({ type: "new_message", organization_id: 7 });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(getMembersMock.mock.calls.length).toBe(calls);

    await act(async () => {
      handler({ type: "members_changed", organization_id: 7 });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(getMembersMock.mock.calls.length).toBe(calls + 1);
    expect(container.textContent).not.toContain("Pending Invitations");
    expect(container.textContent).toContain("Ben");
  });

  it("says Invited for invitations made before emailing was recorded", async () => {
    await render([invitation({ emailed: null })]);

    expect(container.textContent).toContain(`Invited ${date}`);
    expect(container.textContent).not.toContain("Sent ");
  });
});
