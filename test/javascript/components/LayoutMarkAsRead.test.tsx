/**
 * Right click (desktop) or long press (phone) on a sidebar row
 * with unread messages offers "Mark as read" for that channel or DM.
 * Every channel and DM row has the menu, for "Star" or "Unstar".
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

describe("Mark as read from a sidebar row", () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = jest.fn();
  const perform = jest.fn();

  beforeEach(() => {
    perform.mockReset();
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform });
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
    // Mark-reads wait for the subscription to be confirmed
    act(() => notificationsCallbacks().connected());
  };

  const notificationsCallbacks = () =>
    create.mock.calls.find(([params]) => params.channel === "NotificationsChannel")[1];

  const receive = (data: Record<string, unknown>) => {
    act(() => notificationsCallbacks().received(data));
  };

  const row = (name: string) =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).find((link) =>
      link.textContent?.startsWith(name)
    )!;

  // Returns whether the browser's own menu was left alone
  const rightClick = (element: Element, x = 40, y = 120) => {
    let notPrevented = true;
    act(() => {
      notPrevented = element.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y })
      );
    });
    return notPrevented;
  };

  const menu = () => document.querySelector<HTMLElement>("[data-sidebar-row-menu]");
  const menuItems = () =>
    Array.from(menu()?.querySelectorAll<HTMLButtonElement>("[role='menuitem']") ?? []).map(
      (item) => item.textContent
    );

  it("right click on a channel with unread offers Mark as read, which marks that channel", async () => {
    await render();
    receive({ type: "unread_counts", counts: { 11: 3, 12: 0, 21: 0 }, organization_counts: { 7: 3 } });

    expect(rightClick(row("general"))).toBe(false);
    expect(menu()?.getAttribute("role")).toBe("menu");
    expect(menu()?.getAttribute("aria-label")).toBe("general options");
    expect(menuItems()).toEqual(["Mark as read", "Star", "Mute channel", "Move to section..."]);
    expect(document.activeElement?.textContent).toBe("Mark as read");

    await act(async () => menu()!.querySelector<HTMLButtonElement>("[role='menuitem']")!.click());

    expect(perform).toHaveBeenCalledTimes(1);
    expect(perform).toHaveBeenCalledWith("mark_as_read", { channel_id: 11 });
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(row("general"));

    // The server's answer clears the badge, and the menu drops Mark as read
    receive({ type: "unread_counts", counts: { 11: 0, 12: 0, 21: 0 }, organization_counts: { 7: 0 } });
    expect(row("general").querySelector(".bg-parletto-plum")).toBeNull();
    expect(rightClick(row("general"))).toBe(false);
    expect(menuItems()).toEqual(["Star", "Mute channel", "Move to section..."]);
  });

  it("works on a DM too", async () => {
    await render();
    receive({ type: "unread_counts", counts: { 11: 0, 12: 0, 21: 2 }, organization_counts: { 7: 2 } });

    rightClick(row("Grace"));
    await act(async () => menu()!.querySelector<HTMLButtonElement>("[role='menuitem']")!.click());

    expect(perform).toHaveBeenCalledWith("mark_as_read", { channel_id: 21 });
  });

  it("rows without unread offer Star and Move to section, and other rows keep the browser's menu", async () => {
    await render();
    receive({ type: "unread_counts", counts: { 11: 3, 12: 0, 21: 0 }, organization_counts: { 7: 3 } });

    expect(rightClick(row("random"))).toBe(false);
    expect(menuItems()).toEqual(["Star", "Mute channel", "Move to section..."]);
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(rightClick(row("Grace"))).toBe(false);
    expect(menuItems()).toEqual(["Star", "Mute channel", "Move to section..."]);
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(rightClick(row("Your Mentions"))).toBe(true);
    expect(menu()).toBeNull();
  });

  it("a long press opens the menu without opening the channel", async () => {
    jest.useFakeTimers();
    try {
      await render();
      receive({ type: "unread_counts", counts: { 11: 3, 12: 0, 21: 0 }, organization_counts: { 7: 3 } });
      const link = row("general");
      const touch = { clientX: 30, clientY: 100 };

      act(() => {
        link.dispatchEvent(
          Object.assign(new Event("touchstart", { bubbles: true, cancelable: true }), {
            touches: [touch],
            changedTouches: [touch],
          })
        );
      });
      act(() => jest.advanceTimersByTime(600));
      expect(menuItems()).toEqual(["Mark as read", "Star", "Mute channel", "Move to section..."]);

      let notPrevented = true;
      act(() => {
        notPrevented = link.dispatchEvent(
          Object.assign(new Event("touchend", { bubbles: true, cancelable: true }), {
            touches: [],
            changedTouches: [touch],
          })
        );
      });
      // No compatibility click, so the channel doesn't open under the menu
      expect(notPrevented).toBe(false);
      expect(perform).not.toHaveBeenCalled();
      expect(menuItems()).toEqual(["Mark as read", "Star", "Mute channel", "Move to section..."]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("Escape or a click elsewhere closes it without marking", async () => {
    await render();
    receive({ type: "unread_counts", counts: { 11: 3, 12: 0, 21: 0 }, organization_counts: { 7: 3 } });

    rightClick(row("general"));
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(row("general"));

    rightClick(row("general"));
    act(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(menu()).toBeNull();
    expect(perform).not.toHaveBeenCalled();
  });
});
