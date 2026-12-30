/**
 * The phone's bottom tab bar, as Slack's (PCORE-878): Home, DMs, Activity
 * and You, only in the phone layout and only on those screens, never inside
 * a conversation or under a sheet. The DMs tab lists direct messages newest
 * first with their unread badges.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { DirectMessagesPage } from "../../../app/javascript/react/components/pages/DirectMessagesPage";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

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

jest.mock("../../../app/javascript/react/lib/services/messageReminders", () => ({
  messageRemindersService: { list: jest.fn().mockResolvedValue({ reminders: [] }) },
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: {
    show: jest.fn().mockResolvedValue({ organization: { user_role: "member" } }),
    markAllRead: jest.fn(),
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

let mockNotifications = {
  unreadCounts: {} as Record<number, number>,
  organizationCounts: {} as Record<number, number>,
  mentionCounts: {} as Record<number, number>,
  organizationMentionCounts: {} as Record<number, number>,
  markAsRead: jest.fn(),
  releaseUnreadHold: jest.fn(),
};
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => mockNotifications,
  useNotificationSubscription: () => {},
}));

let mockActivityTotal = 0;
jest.mock("../../../app/javascript/react/lib/hooks/useActivityCount", () => ({
  useActivityCount: () => ({ total: mockActivityTotal }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useInbox", () => ({
  useInbox: () => ({ unreadCount: 0, notifications: [] }),
  INBOX_QUERY_KEY: ["inbox"],
}));

jest.mock("../../../app/javascript/react/lib/hooks/useNotificationsPause", () => ({
  useNotificationsPause: () => ({
    pausedUntil: null,
    pausedBySchedule: false,
    pause: jest.fn(),
    resume: jest.fn(),
    saving: false,
  }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({
    data: [{ id: 11, name: "general", kind: "public_channel" }],
    isLoading: false,
  }),
  useDirectMessages: () => ({
    data: [
      {
        id: 21,
        name: "Grace",
        kind: "direct_message",
        dm_user_ids: [2],
        last_message_at: "2026-12-01T10:00:00Z",
        last_message: {
          id: 5,
          user_id: 2,
          preview: "see you at 3",
          created_at: "2026-12-01T10:00:00Z",
          kind: "text",
        },
      },
      {
        id: 22,
        name: "Alan",
        kind: "direct_message",
        dm_user_ids: [3],
        last_message_at: "2026-12-20T10:00:00Z",
      },
    ],
    isLoading: false,
  }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useUnreadIndicator", () => ({
  useUnreadIndicator: () => {},
}));

jest.mock("../../../app/javascript/react/components/search/MessageSearch", () => ({
  MessageSearch: () => <input aria-label="Search" />,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let pathname = "";
const LocationProbe = () => {
  pathname = useLocation().pathname;
  return null;
};

describe("Phone tab bar", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalMatchMedia = window.matchMedia;

  const setPhone = (phone: boolean) => {
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: phone && query.includes("max-width"),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
    }));
  };

  beforeEach(() => {
    mockActivityTotal = 0;
    mockNotifications = {
      ...mockNotifications,
      unreadCounts: {},
      organizationCounts: {},
      mentionCounts: {},
    };
    setPhone(true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.matchMedia = originalMatchMedia;
  });

  // A fresh router each time: MemoryRouter keeps its first entry
  const render = async (path: string) => {
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[path]}>
            <LocationProbe />
            <Routes>
              <Route
                path="/organizations/:organizationId/dms"
                element={
                  <Layout>
                    <DirectMessagesPage />
                  </Layout>
                }
              />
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
        </QueryClientProvider>
      );
    });
  };

  const bar = () => document.querySelector<HTMLElement>("[data-phone-tab-bar]");
  const tab = (name: string) =>
    bar()?.querySelector<HTMLElement>(`[data-phone-tab="${name}"]`) ?? null;
  const click = async (element: HTMLElement) => {
    await act(async () => {
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    });
  };

  it("shows the four tabs on the phone's channel list, Home current", async () => {
    await render("/organizations/7");

    expect(bar()).not.toBeNull();
    expect(
      Array.from(bar()!.querySelectorAll("[data-phone-tab]")).map((el) => el.textContent)
    ).toEqual(["Home", "DMs", "Activity", "A, activeYou"]);
    expect(tab("home")!.getAttribute("aria-current")).toBe("page");
    expect(tab("dms")!.getAttribute("aria-current")).toBeNull();
    expect(tab("you")!.querySelector("[data-you-presence]")!.getAttribute("data-you-presence")).toBe(
      "active"
    );
  });

  it("shows the last message only on the DMs tab, not in the sidebar's DM rows (PCORE-880)", async () => {
    setPhone(false);
    await render("/organizations/7");
    expect(container.textContent).toContain("Grace");
    expect(container.textContent).not.toContain("see you at 3");

    setPhone(true);
    await render("/organizations/7/dms");
    expect(
      container.querySelector('[data-dms-page] [data-dm-row="21"] [data-dm-preview]')!.textContent
    ).toBe("see you at 3");
  });

  it("is absent from md up, on every tab's screen", async () => {
    setPhone(false);
    for (const path of ["/organizations/7", "/organizations/7/dms", "/organizations/7/activity"]) {
      await render(path);
      expect(bar()).toBeNull();
    }
  });

  it("is absent inside a channel, a thread and the other pages", async () => {
    for (const path of [
      "/organizations/7/channels/11",
      "/organizations/7/channels/11/threads/5",
      "/organizations/7/dms/new",
      "/organizations/7/threads",
      "/organizations/7/home",
    ]) {
      await render(path);
      expect(bar()).toBeNull();
    }
  });

  it("navigates Home ↔ DMs ↔ Activity", async () => {
    await render("/organizations/7");

    await click(tab("dms")!);
    expect(pathname).toBe("/organizations/7/dms");
    expect(tab("dms")!.getAttribute("aria-current")).toBe("page");

    await click(tab("activity")!);
    expect(pathname).toBe("/organizations/7/activity");
    expect(tab("activity")!.getAttribute("aria-current")).toBe("page");

    await click(tab("home")!);
    expect(pathname).toBe("/organizations/7");
    expect(tab("home")!.getAttribute("aria-current")).toBe("page");
  });

  it("opens the You sheet from You, and hides while it is open", async () => {
    await render("/organizations/7");

    await click(tab("you")!);

    const sheet = document.querySelector('[role="dialog"][aria-modal="true"]');
    expect(sheet).not.toBeNull();
    expect(sheet!.textContent).toContain("Ada");
    expect(bar()).toBeNull();
  });

  it("hides while any other bottom sheet is open", async () => {
    await render("/organizations/7");
    expect(bar()).not.toBeNull();

    const other = document.createElement("div");
    other.setAttribute("role", "dialog");
    other.setAttribute("aria-modal", "true");
    await act(async () => {
      document.body.appendChild(other);
    });
    expect(bar()).toBeNull();

    await act(async () => {
      other.remove();
    });
    expect(bar()).not.toBeNull();
  });

  it("hides while the search box has the keyboard", async () => {
    await render("/organizations/7");
    const search = container.querySelector<HTMLInputElement>('input[aria-label="Search"]')!;

    act(() => search.focus());
    expect(bar()).toBeNull();
  });

  it("badges Home with the organization's unread away from Home, and Activity", async () => {
    mockNotifications.organizationCounts = { 7: 4 };
    mockActivityTotal = 3;

    await render("/organizations/7");
    expect(tab("home")!.querySelector("[data-tab-badge]")).toBeNull();
    expect(tab("activity")!.querySelector("[data-tab-badge]")!.textContent).toBe("3 unread");

    await render("/organizations/7/activity");
    expect(tab("home")!.querySelector("[data-tab-badge]")!.textContent).toBe("4 unread messages");
  });

  it("lists direct messages newest first with unread badges and New message", async () => {
    mockNotifications.unreadCounts = { 21: 2 };

    await render("/organizations/7/dms");

    const rows = Array.from(container.querySelectorAll<HTMLAnchorElement>("[data-dms-page] [data-dm-row]"));
    expect(rows.map((row) => row.querySelector("[data-dm-unread], span.truncate")!.textContent)).toEqual([
      "Alan",
      "Grace",
    ]);
    expect(rows[1].textContent).toContain("2 unread messages");
    expect(rows[1].getAttribute("href")).toBe("/organizations/7/channels/21");

    const newMessage = Array.from(container.querySelectorAll<HTMLAnchorElement>("a")).find(
      (link) => link.textContent === "New message"
    )!;
    expect(newMessage.getAttribute("href")).toBe("/organizations/7/dms/new");
  });
});
