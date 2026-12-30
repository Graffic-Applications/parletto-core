/**
 * "Close conversation" in a DM's sidebar menu takes it off the sidebar
 * (PCORE-827), and it comes back when the server says a message or opening
 * it reopened it.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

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

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    list: jest.fn(),
    directMessages: jest.fn(),
    star: jest.fn(),
    close: jest.fn(),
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

jest.mock("../../../app/javascript/react/lib/hooks/useUnreadIndicator", () => ({
  useUnreadIndicator: () => {},
}));

jest.mock("../../../app/javascript/react/components/search/MessageSearch", () => ({
  MessageSearch: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const service = channelsService as jest.Mocked<typeof channelsService>;

let pathname = "";
const LocationProbe = () => {
  pathname = useLocation().pathname;
  return null;
};

describe("Close conversation in a sidebar row's menu", () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = jest.fn();
  // The server's closed DMs, left out of its list
  let closed: Set<number>;

  beforeEach(() => {
    closed = new Set();
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    service.list.mockResolvedValue({
      channels: [{ id: 11, name: "general", kind: "public_channel" }],
    } as Awaited<ReturnType<typeof channelsService.list>>);
    // A real request takes a while: the list lands some ticks later, as on a
    // slow CI runner, so the tests wait for it rather than count ticks
    service.directMessages.mockClear().mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return {
      channels: [
        // Newest message first
        { id: 21, name: "Grace", kind: "direct_message", dm_user_ids: [2], last_message_at: "2026-12-29T10:00:00Z" },
        { id: 22, name: "Alan, Edsger", kind: "direct_message", dm_user_ids: [3, 4], last_message_at: "2026-12-29T09:00:00Z" },
      ].filter((dm) => !closed.has(dm.id)),
    } as Awaited<ReturnType<typeof channelsService.directMessages>>;
    });
    service.close.mockReset().mockImplementation(async (id) => {
      closed.add(id);
      return { success: true, closed: true };
    });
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
              <LocationProbe />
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
    act(() => notificationsCallbacks().connected());
    await waitFor(() => expect(dmRows()).toEqual(["Grace", "Alan, Edsger"]));
  };

  const notificationsCallbacks = () =>
    create.mock.calls.find(([params]) => params.channel === "NotificationsChannel")[1];

  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

  // Polls until +check+ passes: a refetch reaches the sidebar through the
  // request and React Query's setTimeout-batched notify, so no fixed number
  // of ticks is enough on every machine
  const waitFor = async (check: () => void, timeout = 5000) => {
    const start = Date.now();
    for (;;) {
      try {
        check();
        return;
      } catch (error) {
        if (Date.now() - start > timeout) throw error;
      }
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    }
  };

  const dmRows = () =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a"))
      .map((link) => link.textContent!.trim())
      .filter((name) => name === "Grace" || name === "Alan, Edsger");

  const row = (name: string) =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).find((link) =>
      link.textContent?.startsWith(name)
    )!;

  const openMenu = (rowName: string) => {
    act(() => {
      row(rowName).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 120 })
      );
    });
    return Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-sidebar-row-menu] [role='menuitem']")
    );
  };

  const choose = async (rowName: string, item: string) => {
    const button = openMenu(rowName).find((b) => b.textContent === item);
    expect(button).toBeDefined();
    await act(async () => button!.click());
    await settle();
  };

  it("is offered on DMs and group DMs, last, and not on channels", async () => {
    await render();

    expect(openMenu("Grace").map((b) => b.textContent).at(-1)).toBe("Close conversation");
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(openMenu("Alan, Edsger").map((b) => b.textContent)).toContain("Close conversation");
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(openMenu("general").map((b) => b.textContent)).not.toContain("Close conversation");
  });

  it("takes the DM off the sidebar and stays on the page", async () => {
    await render("/organizations/7/channels/11");
    expect(dmRows()).toEqual(["Grace", "Alan, Edsger"]);

    await choose("Grace", "Close conversation");

    expect(service.close).toHaveBeenCalledWith(21);
    expect(dmRows()).toEqual(["Alan, Edsger"]);
    expect(pathname).toBe("/organizations/7/channels/11");
  });

  it("goes home when it was the open conversation", async () => {
    await render("/organizations/7/channels/21");

    await choose("Grace", "Close conversation");

    expect(pathname).toBe("/organizations/7");
  });

  it("puts the row back when the server refuses", async () => {
    await render();
    service.close.mockRejectedValueOnce(new Error("nope"));

    await choose("Grace", "Close conversation");

    await waitFor(() => expect(dmRows()).toEqual(["Grace", "Alan, Edsger"]));
  });

  it("comes back when the server says a message reopened it", async () => {
    await render();
    await choose("Grace", "Close conversation");
    expect(dmRows()).toEqual(["Alan, Edsger"]);
    // The refetch after closing has landed, still without it
    await waitFor(() => expect(service.directMessages).toHaveBeenCalledTimes(2));
    await settle();
    expect(dmRows()).toEqual(["Alan, Edsger"]);

    closed.delete(21);
    act(() =>
      notificationsCallbacks().received({
        type: "conversation_closed",
        channel_id: 21,
        organization_id: 7,
        closed: false,
      })
    );

    // The push reaches the sidebar's own query client and refetches its list
    expect(service.directMessages).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(dmRows()).toEqual(["Grace", "Alan, Edsger"]));
  });
});
