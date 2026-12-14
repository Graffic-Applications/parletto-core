/**
 * PCORE-597: the notification inbox lists invitations to other
 * organizations with Accept and Decline right there. Opening it reads them;
 * Accept joins and opens the organization, Decline drops the invitation.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { NotificationsPage } from "../../../app/javascript/react/components/pages/NotificationsPage";
import {
  inboxService,
  InboxNotification,
} from "../../../app/javascript/react/lib/services/inbox";

jest.mock("sonner", () => ({
  toast: Object.assign(jest.fn(), {
    success: jest.fn(),
    error: jest.fn(),
    dismiss: jest.fn(),
  }),
}));

jest.mock("../../../app/javascript/react/lib/services/inbox", () => ({
  inboxService: {
    list: jest.fn(),
    markRead: jest.fn(),
    accept: jest.fn(),
    decline: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ivy" } }),
}));

const mockRefreshOrganizations = jest.fn().mockResolvedValue(undefined);
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ refreshOrganizations: mockRefreshOrganizations }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const service = inboxService as jest.Mocked<typeof inboxService>;

const invitation = (id: number, name: string, read = false): InboxNotification => ({
  id,
  kind: "organization_invitation",
  read,
  created_at: "2026-12-14T10:00:00Z",
  invitation: {
    id: id * 10,
    role: "member",
    expires_at: "2026-12-21T10:00:00Z",
    invited_by_name: "Olive Owner",
    organization: { id: id * 100, name, member_count: 3 },
  },
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("NotificationsPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={["/notifications"]}>
            <Routes>
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/organizations/:id" element={<div data-org-page>Org</div>} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flush();
    await flush();
  };

  const row = (id: number) => container.querySelector(`[data-inbox-notification="${id}"]`);
  const button = (id: number, label: string) =>
    Array.from(row(id)!.querySelectorAll("button")).find((b) => b.textContent === label)!;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    jest.clearAllMocks();
    service.markRead.mockResolvedValue({ unread_count: 0 });
    sessionStorage.clear();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lists invitations with who invited, marks them read and keeps the New dot", async () => {
    service.list
      .mockResolvedValueOnce({ notifications: [invitation(1, "Acme"), invitation(2, "Beta", true)], unread_count: 1 })
      .mockResolvedValue({ notifications: [invitation(1, "Acme", true), invitation(2, "Beta", true)], unread_count: 0 });

    await render();

    expect(row(1)?.textContent).toContain("Olive Owner invited you to join Acme");
    expect(row(1)?.textContent).toContain("3 members");
    expect(row(2)?.textContent).toContain("to join Beta");
    expect(service.markRead).toHaveBeenCalledTimes(1);
    expect(row(1)?.querySelector("[data-inbox-new]")).not.toBeNull();
    expect(row(2)?.querySelector("[data-inbox-new]")).toBeNull();
    // The toasts for them close
    expect(toast.dismiss).toHaveBeenCalledWith("invitation-10");
  });

  it("shows an empty state and reads nothing when there are no notifications", async () => {
    service.list.mockResolvedValue({ notifications: [], unread_count: 0 });

    await render();

    expect(container.querySelector("[data-inbox-empty]")).not.toBeNull();
    expect(service.markRead).not.toHaveBeenCalled();
  });

  it("Accept joins, makes the organization current and opens it", async () => {
    service.list.mockResolvedValue({ notifications: [invitation(1, "Acme", true)], unread_count: 0 });
    service.accept.mockResolvedValue({
      success: true,
      organization: { id: 100, name: "Acme" },
      redirect_url: "/organizations/100",
      message: "Welcome to Acme!",
    });
    await render();

    await act(async () => button(1, "Accept").click());
    await flush();

    expect(service.accept).toHaveBeenCalledWith(1);
    expect(sessionStorage.getItem("current_organization_id")).toBe("100");
    expect(mockRefreshOrganizations).toHaveBeenCalled();
    expect(container.querySelector("[data-org-page]")).not.toBeNull();
  });

  it("Decline drops the invitation from the list", async () => {
    service.list
      .mockResolvedValueOnce({ notifications: [invitation(1, "Acme", true)], unread_count: 0 })
      .mockResolvedValue({ notifications: [], unread_count: 0 });
    service.decline.mockResolvedValue({ success: true });
    await render();

    await act(async () => button(1, "Decline").click());
    await flush();
    await flush();

    expect(service.decline).toHaveBeenCalledWith(1);
    expect(row(1)).toBeNull();
    expect(container.querySelector("[data-inbox-empty]")).not.toBeNull();
  });
});
