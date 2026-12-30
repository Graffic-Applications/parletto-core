/**
 * A muted channel or DM is dimmed in the sidebar and listed after the
 * unmuted ones in its section, as in Slack (PCORE-841). Mute and Unmute in
 * a row's menu dim it and move it at once, before the server answers.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import type { Channel, NotificationLevel } from "../../../app/javascript/react/types";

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
    setNotificationLevel: jest.fn(),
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

describe("Muted rows in the sidebar", () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = jest.fn();
  // The server's notification levels, by channel id
  let levels: Record<number, NotificationLevel>;
  // Answers to setNotificationLevel, held until the test lets them go
  let answer: { resolve: () => void; reject: (error: Error) => void } | null;

  const channel = (id: number, name: string, extra: Partial<Channel> = {}) =>
    ({ id, name, kind: "public_channel", muted: levels[id] === "muted", ...extra }) as Channel;

  beforeEach(() => {
    levels = { 11: "muted", 14: "muted", 21: "muted" };
    answer = null;
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    // A real request takes a while, as on a slow CI runner, so the tests
    // wait for the lists rather than count ticks
    service.list.mockClear().mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return {
        channels: [
          channel(11, "alpha"),
          channel(12, "beta"),
          channel(13, "gamma"),
          channel(14, "starred-muted", { starred: true }),
          channel(15, "starred-loud", { starred: true }),
        ],
      } as Awaited<ReturnType<typeof channelsService.list>>;
    });
    service.directMessages.mockClear().mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return {
        channels: [
          // Newest message first
          channel(21, "Grace", { kind: "direct_message", dm_user_ids: [2], last_message_at: "2026-12-29T10:00:00Z" }),
          channel(22, "Alan", { kind: "direct_message", dm_user_ids: [3], last_message_at: "2026-12-29T09:00:00Z" }),
        ],
      } as Awaited<ReturnType<typeof channelsService.directMessages>>;
    });
    service.setNotificationLevel.mockReset().mockImplementation(
      (id, level) =>
        new Promise((resolve, reject) => {
          answer = {
            resolve: () => {
              levels[id] = level;
              resolve({ success: true, notification_level: level, muted: level === "muted" });
            },
            reject,
          };
        })
    );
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
    act(() => notificationsCallbacks().connected());
    await waitFor(() => expect(rows("Direct messages")).toEqual(["Alan", "Grace"]));
  };

  const notificationsCallbacks = () =>
    create.mock.calls.find(([params]) => params.channel === "NotificationsChannel")[1];

  // Polls until +check+ passes (see ci-node20: no fixed number of ticks)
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

  // The names in a section, top to bottom
  const rows = (title: string) => {
    const heading = Array.from(container.querySelectorAll("nav .uppercase")).find(
      (el) => el.textContent === title
    );
    const list = heading?.parentElement?.parentElement?.querySelector("ul");
    return Array.from(list?.querySelectorAll("[data-sidebar-label]") ?? []).map(
      (label) => label.textContent
    );
  };

  const row = (name: string) =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a[data-sidebar-row]")).find(
      (link) => link.querySelector("[data-sidebar-label]")?.textContent === name
    )!;

  const dimmed = (name: string) => {
    const link = row(name);
    return (
      link.hasAttribute("data-sidebar-muted") &&
      link.querySelector("[data-sidebar-label]")!.classList.contains("text-gray-500")
    );
  };

  const choose = async (name: string, item: string) => {
    act(() => {
      row(name).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 120 })
      );
    });
    const button = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-sidebar-row-menu] [role='menuitem']")
    ).find((b) => b.textContent === item);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };

  it("dims muted rows and lists them after the unmuted ones in each section", async () => {
    await render();

    expect(rows("Channels")).toEqual(["beta", "gamma", "alpha"]);
    expect(rows("Direct messages")).toEqual(["Alan", "Grace"]);
    expect(rows("Starred")).toEqual(["starred-loud", "starred-muted"]);
    expect(dimmed("alpha")).toBe(true);
    expect(dimmed("Grace")).toBe(true);
    expect(dimmed("starred-muted")).toBe(true);
    expect(dimmed("beta")).toBe(false);
    expect(dimmed("Alan")).toBe(false);
    // Screen readers hear it after the name
    expect(row("alpha").querySelector(".sr-only")?.textContent).toBe(", muted");
    expect(row("beta").textContent).not.toContain("muted");
  });

  it("keeps a muted channel's mention badge", async () => {
    await render();
    act(() =>
      notificationsCallbacks().received({
        type: "unread_counts",
        counts: { 11: 1 },
        organization_counts: { 7: 1 },
        mention_counts: { 11: 1 },
        organization_mention_counts: { 7: 1 },
      })
    );

    await waitFor(() =>
      expect(row("alpha").querySelector(".bg-parletto-plum")?.textContent).toBe("1 mention")
    );
    expect(row("alpha").hasAttribute("data-sidebar-muted")).toBe(true);
    expect(rows("Channels")).toEqual(["beta", "gamma", "alpha"]);
  });

  it("still lists the open channel when it is muted", async () => {
    await render("/organizations/7/channels/11");

    expect(row("alpha").getAttribute("aria-current")).toBe("page");
    expect(rows("Channels")).toEqual(["beta", "gamma", "alpha"]);
  });

  it("mutes from the row's menu at once, before the server answers, and unmutes back", async () => {
    await render();

    await choose("beta", "Mute channel");
    expect(service.setNotificationLevel).toHaveBeenCalledWith(12, "muted");
    // No waiting on the server: the row is dimmed and last while its answer
    // is still held (React Query renders it on a setTimeout, hence waitFor)
    await waitFor(() => expect(dimmed("beta")).toBe(true));
    expect(rows("Channels")).toEqual(["gamma", "alpha", "beta"]);
    await act(async () => answer!.resolve());
    await waitFor(() => expect(service.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(rows("Channels")).toEqual(["gamma", "alpha", "beta"]));
    expect(dimmed("beta")).toBe(true);

    await choose("Grace", "Unmute conversation");
    expect(service.setNotificationLevel).toHaveBeenLastCalledWith(21, "all");
    await waitFor(() => expect(dimmed("Grace")).toBe(false));
    expect(rows("Direct messages")).toEqual(["Grace", "Alan"]);
    await act(async () => answer!.resolve());
    // The DM list refetches too, and keeps it unmuted
    await waitFor(() => expect(service.directMessages).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(rows("Direct messages")).toEqual(["Grace", "Alan"]));
    expect(dimmed("Grace")).toBe(false);
  });

  it("puts the row back when the server refuses", async () => {
    await render();

    await choose("alpha", "Unmute channel");
    await waitFor(() => expect(rows("Channels")).toEqual(["alpha", "beta", "gamma"]));
    await act(async () => answer!.reject(new Error("nope")));

    await waitFor(() => expect(rows("Channels")).toEqual(["beta", "gamma", "alpha"]));
    expect(dimmed("alpha")).toBe(true);
  });
});
