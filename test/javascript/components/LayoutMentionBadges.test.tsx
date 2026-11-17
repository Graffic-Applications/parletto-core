/**
 * As in Slack (PCORE-479): a channel row with plain unreads is
 * bold with no number, its number counts the unread messages that mention
 * the user; a DM row keeps its unread count; Your Mentions shows the
 * channels' mention total. Opening the channel clears both.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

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

// The sidebar's Threads dot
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
    data: [{ id: 21, name: "Grace", kind: "dm", dm_user_ids: [2] }],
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

describe("Sidebar mention badges", () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = jest.fn();

  beforeEach(() => {
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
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

  const receive = (data: Record<string, unknown>) => {
    const call = create.mock.calls.find(([params]) => params.channel === "NotificationsChannel");
    act(() => call[1].received({ type: "unread_counts", ...data }));
  };

  const row = (label: string) =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).find(
      (link) => link.textContent!.startsWith(label)
    )!;
  const badge = (label: string) => row(label).querySelector(".bg-parletto-plum")?.textContent?.trim();
  const bold = (label: string) => !!row(label).querySelector("[data-sidebar-unread]");

  // B came back to General with an @mention of them, a plain post and a
  // thread reply: 3 unread, 1 mention
  it("a channel with a mention among its unreads is bold with the mention count", async () => {
    await render();
    receive({
      counts: { 11: 3, 12: 0, 21: 0 },
      organization_counts: { 7: 3 },
      mention_counts: { 11: 1, 12: 0 },
      organization_mention_counts: { 7: 1 },
    });

    expect(bold("general")).toBe(true);
    expect(badge("general")).toBe("1 mention");
    expect(bold("random")).toBe(false);
    expect(badge("random")).toBeUndefined();
  });

  it("a channel with plain unreads only is bold with no number", async () => {
    await render();
    receive({
      counts: { 11: 2, 12: 0, 21: 0 },
      organization_counts: { 7: 2 },
      mention_counts: { 11: 0, 12: 0 },
      organization_mention_counts: { 7: 0 },
    });

    expect(bold("general")).toBe(true);
    expect(badge("general")).toBeUndefined();
  });

  it("a DM keeps its unread count badge", async () => {
    await render();
    receive({
      counts: { 11: 0, 12: 0, 21: 2 },
      organization_counts: { 7: 2 },
      mention_counts: { 11: 0, 12: 0 },
      organization_mention_counts: { 7: 2 },
    });

    expect(badge("Grace")).toBe("2 unread messages");
    expect(badge("Your Mentions")).toBeUndefined();
  });

  it("Your Mentions shows the channels' mention total, and it clears with them", async () => {
    await render();
    expect(badge("Your Mentions")).toBeUndefined();

    receive({
      counts: { 11: 3, 12: 2, 21: 1 },
      organization_counts: { 7: 6 },
      mention_counts: { 11: 1, 12: 2 },
      organization_mention_counts: { 7: 4 },
    });
    expect(badge("Your Mentions")).toBe("3 mentions");

    // Opening general: the server sends its counts at 0
    receive({
      counts: { 11: 0, 12: 2, 21: 1 },
      organization_counts: { 7: 3 },
      mention_counts: { 11: 0, 12: 2 },
      organization_mention_counts: { 7: 3 },
    });
    expect(bold("general")).toBe(false);
    expect(badge("general")).toBeUndefined();
    expect(badge("Your Mentions")).toBe("2 mentions");
  });
});
