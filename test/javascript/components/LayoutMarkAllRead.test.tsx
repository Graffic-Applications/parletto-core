/**
 * "Mark all as read" in the organization menu and on Shift+Esc
 * clears every unread badge of the current organization.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";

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

describe("Mark all as read", () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = jest.fn();
  const markAllRead = organizationsService.markAllRead as jest.Mock;

  beforeEach(() => {
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    markAllRead.mockReset().mockResolvedValue({ status: 204 });
    (toast.success as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async (path = "/organizations/7/home") => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <NotificationsProvider>
            <MemoryRouter initialEntries={[path]}>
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

  // What the server sends on connect: unread in two channels and the DM,
  // every channel unread a mention so the rows have numbers
  const receiveUnread = (counts: Record<number, number>, organizationCounts: Record<number, number>) => {
    const call = create.mock.calls.find(([params]) => params.channel === "NotificationsChannel");
    const mentionCounts = Object.fromEntries(
      Object.entries(counts).filter(([id]) => id !== "21")
    );
    act(() =>
      call[1].received({
        type: "unread_counts",
        counts,
        organization_counts: organizationCounts,
        mention_counts: mentionCounts,
      })
    );
  };

  // The channel and DM rows' badges; the Unreads row has the total, Your
  // Mentions the channels'
  const badges = () =>
    Array.from(
      container.querySelectorAll(
        'nav a:not([href$="/unreads"]):not([href$="/mentions"]) .bg-parletto-plum'
      )
    ).map((badge) => badge.textContent?.trim());

  const unreadsBadge = () =>
    container.querySelector('nav a[href$="/unreads"] .bg-parletto-plum')?.textContent?.trim();

  const mentionsBadge = () =>
    container.querySelector('nav a[href$="/mentions"] .bg-parletto-plum')?.textContent?.trim();

  const markAllReadButtons = () =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("button")).filter(
      (button) => button.getAttribute("aria-label") === "Mark all as read"
    );

  const pressShiftEscape = async () => {
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", shiftKey: true }));
    });
  };

  it("hides the menu item when nothing is unread", async () => {
    await render();
    receiveUnread({ 11: 0, 12: 0, 21: 0 }, { 7: 0, 8: 5 });

    expect(markAllReadButtons()).toHaveLength(0);
    await pressShiftEscape();
    expect(markAllRead).not.toHaveBeenCalled();
  });

  it("shows the item with its shortcut while something is unread", async () => {
    await render();
    receiveUnread({ 11: 3, 12: 0, 21: 1 }, { 7: 4 });

    const [button] = markAllReadButtons();
    expect(button.title).toBe("Mark all as read (Shift+Esc)");
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Shift+Escape");
    expect(button.querySelector("kbd")?.textContent).toBe("⇧Esc");
  });

  it("Shift+Esc calls the API, clears the badges and says all caught up", async () => {
    await render();
    receiveUnread({ 11: 3, 12: 2, 21: 1 }, { 7: 6 });
    expect(badges()).toEqual(["3 mentions", "2 mentions", "1 unread message"]);
    expect(unreadsBadge()).toBe("6 unread messages");
    expect(mentionsBadge()).toBe("5 mentions");

    await pressShiftEscape();

    expect(markAllRead).toHaveBeenCalledWith(7);
    expect(badges()).toEqual([]);
    expect(unreadsBadge()).toBeUndefined();
    expect(mentionsBadge()).toBeUndefined();
    expect(markAllReadButtons()).toHaveLength(0);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toBe("All caught up");
  });

  it("the menu item does the same", async () => {
    await render();
    receiveUnread({ 11: 3, 12: 0, 21: 0 }, { 7: 3 });

    await act(async () => markAllReadButtons()[0].click());

    expect(markAllRead).toHaveBeenCalledWith(7);
    expect(badges()).toEqual([]);
  });

  it("leaves the badges when the server refuses", async () => {
    markAllRead.mockRejectedValue(new Error("nope"));
    await render();
    receiveUnread({ 11: 3, 12: 0, 21: 0 }, { 7: 3 });

    await pressShiftEscape();

    expect(badges()).toEqual(["3 mentions"]);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });

  // Esc on a channel marks just that one read, as its row's "Mark as read"
  // (PCORE-922)
  it("Esc on a channel marks it read", async () => {
    await render("/organizations/7/channels/11");
    act(() => {
      const call = create.mock.calls.find(([params]) => params.channel === "NotificationsChannel");
      call[1].connected();
    });
    receiveUnread({ 11: 3, 12: 2, 21: 0 }, { 7: 5 });
    const { perform } = create.mock.results.find(
      (_, i) => create.mock.calls[i][0].channel === "NotificationsChannel"
    )!.value;
    perform.mockClear();

    await act(async () => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
      );
    });

    expect(perform).toHaveBeenCalledWith("mark_as_read", { channel_id: 11 });
    expect(perform).toHaveBeenCalledTimes(1);
    expect(markAllRead).not.toHaveBeenCalled();
  });

  it("leaves Shift+Esc to an open dialog", async () => {
    await render();
    receiveUnread({ 11: 3, 12: 0, 21: 0 }, { 7: 3 });
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);

    await pressShiftEscape();

    expect(markAllRead).not.toHaveBeenCalled();
    dialog.remove();
  });
});
