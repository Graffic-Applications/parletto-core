/**
 * The sidebar's "Unreads only" filter hides channels and DMs with nothing
 * unread but the open one, brings a row back when a message arrives, and
 * says so when everything is read. Direct messages sort by recent activity
 * or A–Z. Both are kept per user and organization on this device
 * (PCORE-818).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { threadsService } from "../../../app/javascript/react/lib/services/threads";
import {
  dmSortStorageKey,
  unreadsOnlyStorageKey,
} from "../../../app/javascript/react/lib/hooks/useSidebarPreferences";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/threads", () => ({
  threadsService: { list: jest.fn(), unread: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/savedMessages", () => ({
  savedMessagesService: {
    list: jest.fn().mockResolvedValue({ success: true, saved_messages: [], message_ids: [] }),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/messageReminders", () => ({
  messageRemindersService: {
    list: jest.fn().mockResolvedValue({ success: true, reminders: [] }),
  },
}));

let mockUser = { id: 1, name: "Ada" };
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

const mockOrganization = { id: 7, name: "Org" };
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: mockOrganization, loading: false }),
}));

let mockNotifications = {
  unreadCounts: {} as Record<number, number>,
  organizationCounts: {} as Record<number, number>,
  mentionCounts: {} as Record<number, number>,
};
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => mockNotifications,
  useNotificationSubscription: () => {},
}));

let mockChannels: Array<Record<string, unknown>> = [];
// Newest message first, as the server sends them
let mockDirectMessages: Array<Record<string, unknown>> = [];
jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({ data: mockChannels, isLoading: false }),
  useDirectMessages: () => ({ data: mockDirectMessages, isLoading: false }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useUnreadIndicator", () => ({
  useUnreadIndicator: () => {},
}));

jest.mock("../../../app/javascript/react/components/layout/OrganizationsSidebar", () => ({
  OrganizationsSidebar: () => null,
}));

jest.mock("../../../app/javascript/react/components/search/MessageSearch", () => ({
  MessageSearch: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const unread = threadsService.unread as jest.Mock;

const counts = (unreadCounts: Record<number, number>) => ({
  unreadCounts,
  organizationCounts: { 7: Object.values(unreadCounts).reduce((a, b) => a + b, 0) },
  mentionCounts: {},
});

describe("sidebar Unreads only and DM sort", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    window.localStorage.clear();
    mockUser = { id: 1, name: "Ada" };
    mockChannels = [
      { id: 3, name: "general", organization_id: 7 },
      { id: 4, name: "launches", organization_id: 7 },
      { id: 5, name: "random", organization_id: 7 },
      { id: 6, name: "watercooler", organization_id: 7, starred: true },
    ];
    mockDirectMessages = [
      { id: 20, name: "Zoe", kind: "direct_message", organization_id: 7 },
      { id: 21, name: "Bea", kind: "direct_message", organization_id: 7 },
      { id: 22, name: "Cal", kind: "direct_message", organization_id: 7 },
    ];
    mockNotifications = counts({ 3: 0, 4: 2, 5: 0, 6: 0, 20: 0, 21: 0, 22: 0 });
    unread.mockReset();
    unread.mockResolvedValue({ unread_threads: 0 });
    queryClient = new QueryClient();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

  // general (3) is open
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
        <Routes>
          <Route
            path="/organizations/:organizationId/*"
            element={<Layout><span>content</span></Layout>}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );

  const render = async () => {
    await act(async () => root.render(tree()));
    await settle();
  };

  // A new unread payload from the server
  const receive = async (unreadCounts: Record<number, number>) => {
    mockNotifications = counts(unreadCounts);
    await render();
  };

  const filterToggle = () =>
    container.querySelector<HTMLButtonElement>("[data-unreads-only-toggle]")!;
  const toggleFilter = async () => {
    await act(async () => filterToggle().click());
    await settle();
  };

  const rowLabels = () =>
    Array.from(container.querySelectorAll("nav [data-sidebar-label]")).map(
      (label) => label.textContent
    );
  const sectionTitles = () =>
    Array.from(container.querySelectorAll("nav .uppercase")).map((title) => title.textContent);
  const dmLabels = () => {
    const header = Array.from(container.querySelectorAll("nav .uppercase")).find(
      (title) => title.textContent === "Direct messages"
    )!;
    return Array.from(
      header.parentElement!.parentElement!.querySelectorAll("[data-sidebar-label]")
    ).map((label) => label.textContent);
  };

  it("shows every row until switched on, then only unread ones and the open channel", async () => {
    await render();
    expect(filterToggle().getAttribute("aria-pressed")).toBe("false");
    expect(rowLabels()).toEqual(
      expect.arrayContaining(["general", "launches", "random", "watercooler", "Zoe"])
    );

    await toggleFilter();
    expect(filterToggle().getAttribute("aria-pressed")).toBe("true");
    const rows = rowLabels();
    expect(rows).toContain("launches");
    // Open, though read
    expect(rows).toContain("general");
    expect(rows).not.toContain("random");
    expect(rows).not.toContain("watercooler");
    expect(rows).not.toContain("Zoe");
    // Activity stays; Starred and Direct messages have nothing left
    expect(rows).toContain("Unreads");
    expect(sectionTitles()).toEqual(["Activity", "Channels"]);

    await toggleFilter();
    expect(rowLabels()).toContain("random");
    expect(sectionTitles()).toContain("Direct messages");
  });

  it("brings a row back live when it gets a message, and drops it once read", async () => {
    await render();
    await toggleFilter();
    expect(rowLabels()).not.toContain("Bea");
    expect(rowLabels()).not.toContain("watercooler");

    await receive({ 3: 0, 4: 2, 5: 0, 6: 1, 20: 0, 21: 1, 22: 0 });
    expect(rowLabels()).toContain("Bea");
    // A starred row with unread stays, in Starred
    expect(rowLabels()).toContain("watercooler");
    expect(sectionTitles()).toEqual(["Activity", "Starred", "Channels", "Direct messages"]);

    await receive({ 3: 0, 4: 0, 5: 0, 6: 1, 20: 0, 21: 0, 22: 0 });
    expect(rowLabels()).not.toContain("Bea");
    expect(rowLabels()).not.toContain("launches");
    expect(rowLabels()).toContain("general");
  });

  it("says you're all caught up, with a link to Unreads, when nothing is unread", async () => {
    mockNotifications = counts({ 3: 0, 4: 0, 5: 0, 6: 0, 20: 0, 21: 0, 22: 0 });
    await render();
    expect(container.querySelector("[data-caught-up]")).toBeNull();

    await toggleFilter();
    const caughtUp = container.querySelector("[data-caught-up]")!;
    expect(caughtUp.textContent).toContain("You’re all caught up");
    expect(caughtUp.querySelector("a")!.getAttribute("href")).toBe("/organizations/7/unreads");
    // The open channel is still there to go back to
    expect(rowLabels()).toContain("general");

    await receive({ 3: 0, 4: 1, 5: 0, 6: 0, 20: 0, 21: 0, 22: 0 });
    expect(container.querySelector("[data-caught-up]")).toBeNull();
  });

  it("is remembered per user and organization", async () => {
    await render();
    await toggleFilter();
    expect(window.localStorage.getItem(unreadsOnlyStorageKey(1, 7))).toBe("1");

    act(() => root.unmount());
    root = createRoot(container);
    mockUser = { id: 2, name: "Bea" };
    await render();
    expect(filterToggle().getAttribute("aria-pressed")).toBe("false");

    act(() => root.unmount());
    root = createRoot(container);
    mockUser = { id: 1, name: "Ada" };
    await render();
    expect(filterToggle().getAttribute("aria-pressed")).toBe("true");
    expect(rowLabels()).not.toContain("random");
  });

  it("sorts Direct messages by recent activity, moving one that gets a message to the top", async () => {
    await render();
    expect(dmLabels()).toEqual(["Zoe", "Bea", "Cal"]);

    await receive({ 3: 0, 4: 2, 5: 0, 6: 0, 20: 0, 21: 0, 22: 1 });
    expect(dmLabels()).toEqual(["Cal", "Zoe", "Bea"]);
  });

  it("sorts Direct messages A–Z from the section's menu, and back", async () => {
    await render();
    const menuButton = () =>
      container.querySelector<HTMLButtonElement>(
        "button[aria-label='Direct message options']"
      )!;
    const choose = async (label: string) => {
      await act(async () => menuButton().click());
      const item = Array.from(
        document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")
      ).find((button) => button.textContent === label)!;
      await act(async () => item.click());
      await settle();
    };

    await choose("Sort A–Z");
    expect(dmLabels()).toEqual(["Bea", "Cal", "Zoe"]);
    expect(window.localStorage.getItem(dmSortStorageKey(1, 7))).toBe("alphabetical");

    await choose("Sort by recent activity");
    expect(dmLabels()).toEqual(["Zoe", "Bea", "Cal"]);
    expect(window.localStorage.getItem(dmSortStorageKey(1, 7))).toBeNull();
  });
});
