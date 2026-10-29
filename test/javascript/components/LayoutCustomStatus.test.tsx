/**
 * PCORE-213: the sidebar shows a one-to-one DM partner's custom status emoji
 * after their name, from the presence channel.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
  disconnectConsumer: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: {
    show: jest.fn().mockResolvedValue({ organization: { user_role: "member" } }),
    markAllRead: jest.fn(),
  },
}));

// The sidebar's Threads dot (PCORE-234)
jest.mock("../../../app/javascript/react/lib/services/threads", () => ({
  threadsService: {
    list: jest.fn().mockResolvedValue({ threads: [], page: 1, has_more: false }),
    unread: jest.fn().mockResolvedValue({ unread_threads: 0 }),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/savedMessages", () => ({
  savedMessagesService: {
    list: jest.fn().mockResolvedValue({ success: true, saved_messages: [], message_ids: [] }),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

const mockOrganization = { id: 7, name: "Org" };
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({
    currentOrganization: mockOrganization,
    organizations: [mockOrganization],
    switchOrganization: jest.fn(),
    loading: false,
  }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({
    data: [
      { id: 11, name: "general", kind: "public_channel" },
      { id: 12, name: "random", kind: "public_channel" },
    ],
    isLoading: false,
  }),
  useDirectMessages: () => ({
    data: [
      { id: 21, name: "Grace", kind: "dm", dm_user_ids: [2] },
      { id: 22, name: "Grace, Hal", kind: "dm", dm_user_ids: [2, 3] },
    ],
    isLoading: false,
  }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useUnreadIndicator", () => ({
  useUnreadIndicator: () => {},
}));

jest.mock("../../../app/javascript/react/components/search/MessageSearch", () => ({
  MessageSearch: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("custom status in the sidebar's direct messages", () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = jest.fn();

  beforeEach(() => {
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    jest.spyOn(console, "log").mockImplementation(() => {});
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.restoreAllMocks();
  });

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <NotificationsProvider>
            <MemoryRouter initialEntries={["/organizations/7/home"]}>
              <Routes>
                <Route
                  path="/organizations/:organizationId/*"
                  element={
                    <Layout>
                      <span>page</span>
                    </Layout>
                  }
                />
              </Routes>
            </MemoryRouter>
          </NotificationsProvider>
        </QueryClientProvider>
      );
    });
  };

  const presence = (data: unknown) => {
    const call = create.mock.calls.find(([params]) => params.channel === "PresenceChannel")!;
    act(() => call[1].received(data));
  };

  const dmLink = (href: string) =>
    container.querySelector(`a[href='${href}']`) as HTMLAnchorElement;

  it("shows the other member's emoji in a one-to-one DM, with the text in its accessible name", async () => {
    await render();
    presence({
      type: "online",
      user_ids: [],
      statuses: {
        "2": { emoji: "🌴", text: "On vacation", expires_at: null },
        "3": { emoji: "📅", text: "In a meeting", expires_at: null },
      },
    });

    const grace = dmLink("/organizations/7/channels/21");
    expect(grace.textContent).toContain("Grace🌴Status: On vacation");
    expect(grace.querySelector("[title='On vacation']")).not.toBeNull();
    // A group DM has no single person to show
    expect(dmLink("/organizations/7/channels/22").textContent).not.toContain("Status:");
  });

  it("hides an expired status and follows changes", async () => {
    await render();
    presence({
      type: "online",
      user_ids: [],
      statuses: {
        "2": { emoji: "📅", text: "In a meeting", expires_at: new Date(Date.now() - 1000).toISOString() },
      },
    });
    expect(dmLink("/organizations/7/channels/21").textContent).not.toContain("Status:");

    presence({ type: "status", user_id: 2, status: { emoji: "🚌", text: "Commuting", expires_at: null } });
    expect(dmLink("/organizations/7/channels/21").textContent).toContain("Status: Commuting");

    presence({ type: "status", user_id: 2, status: null });
    expect(dmLink("/organizations/7/channels/21").textContent).not.toContain("Status:");
  });
});
