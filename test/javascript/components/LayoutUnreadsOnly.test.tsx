/**
 * The sidebar's "Unreads only" filter hides channels and DMs with nothing
 * unread but the open one, brings a row back when a message arrives, and
 * says so when everything is read. Each section sorts Alphabetically or By
 * recent activity from its header menu, Direct messages by recent activity
 * and the others A–Z by default. Both are kept per user and organization
 * on this device (PCORE-818, PCORE-872).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { threadsService } from "../../../app/javascript/react/lib/services/threads";
import {
  dmSortStorageKey,
  sectionSortStorageKey,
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

// The cable handlers the sidebar subscribed, for live message events
const mockSubscribers = new Set<(data: Record<string, unknown>) => void>();
let mockNotifications = {
  unreadCounts: {} as Record<number, number>,
  organizationCounts: {} as Record<number, number>,
  mentionCounts: {} as Record<number, number>,
};
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => mockNotifications,
  useNotificationSubscription: (handler: (data: Record<string, unknown>) => void) => {
    mockSubscribers.add(handler);
  },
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
    mockSubscribers.clear();
    // A–Z, as the server sends them; random had the latest message
    mockChannels = [
      { id: 3, name: "general", organization_id: 7, last_message_at: "2026-12-29T08:00:00Z" },
      { id: 4, name: "launches", organization_id: 7, last_message_at: "2026-12-29T09:00:00Z" },
      { id: 5, name: "random", organization_id: 7, last_message_at: "2026-12-29T10:00:00Z" },
      { id: 6, name: "watercooler", organization_id: 7, starred: true, last_message_at: null },
    ];
    mockDirectMessages = [
      { id: 20, name: "Zoe", kind: "direct_message", organization_id: 7, last_message_at: "2026-12-29T10:30:00Z" },
      { id: 21, name: "Bea", kind: "direct_message", organization_id: 7, last_message_at: "2026-12-29T10:20:00Z" },
      { id: 22, name: "Cal", kind: "direct_message", organization_id: 7, last_message_at: "2026-12-29T10:10:00Z" },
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
  const sectionLabels = (title: string) => {
    const header = Array.from(container.querySelectorAll("nav .uppercase")).find(
      (element) => element.textContent === title
    )!;
    return Array.from(
      header.parentElement!.parentElement!.querySelectorAll("[data-sidebar-label]")
    ).map((label) => label.textContent);
  };
  const dmLabels = () => sectionLabels("Direct messages");

  // Opens a section's header menu and picks one of its items
  const choose = async (menuLabel: string, item: string) => {
    const button = container.querySelector<HTMLButtonElement>(
      `button[aria-label='${menuLabel}']`
    )!;
    await act(async () => button.click());
    const option = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-sidebar-row-menu] button")
    ).find((element) => element.textContent === item)!;
    await act(async () => option.click());
    await settle();
  };
  // The Sort choices of a section's menu and which one is checked, then closed
  const sortChoices = async (menuLabel: string) => {
    const button = container.querySelector<HTMLButtonElement>(
      `button[aria-label='${menuLabel}']`
    )!;
    await act(async () => button.click());
    const group = document.querySelector("[data-sidebar-row-menu] [role=group][aria-label=Sort]")!;
    const choices = Array.from(group.querySelectorAll("[role=menuitemradio]")).map(
      (item) => `${item.textContent}${item.getAttribute("aria-checked") === "true" ? " ✓" : ""}`
    );
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    return choices;
  };
  // A message arriving over the cable
  const message = async (type: string, channelId: number) => {
    await act(async () => mockSubscribers.forEach((handler) => handler({ type, channel_id: channelId })));
    await settle();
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
    expect(await sortChoices("Direct message options")).toEqual([
      "Alphabetically",
      "By recent activity ✓",
    ]);

    await choose("Direct message options", "Alphabetically");
    expect(dmLabels()).toEqual(["Bea", "Cal", "Zoe"]);
    expect(window.localStorage.getItem(dmSortStorageKey(1, 7))).toBe("alphabetical");
    expect(await sortChoices("Direct message options")).toEqual([
      "Alphabetically ✓",
      "By recent activity",
    ]);

    await choose("Direct message options", "By recent activity");
    expect(dmLabels()).toEqual(["Zoe", "Bea", "Cal"]);
    expect(window.localStorage.getItem(dmSortStorageKey(1, 7))).toBeNull();
  });

  it("sorts Channels alphabetically until By recent activity is chosen, and remembers it", async () => {
    await render();
    expect(sectionLabels("Channels")).toEqual(["general", "launches", "random"]);
    expect(await sortChoices("Channel options")).toEqual([
      "Alphabetically ✓",
      "By recent activity",
    ]);

    await choose("Channel options", "By recent activity");
    expect(sectionLabels("Channels")).toEqual(["random", "launches", "general"]);
    expect(JSON.parse(window.localStorage.getItem(sectionSortStorageKey(1, 7))!)).toEqual({
      channels: "recent",
    });
    // Direct messages keep their own
    expect(dmLabels()).toEqual(["Zoe", "Bea", "Cal"]);

    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(sectionLabels("Channels")).toEqual(["random", "launches", "general"]);
    expect(await sortChoices("Channel options")).toEqual([
      "Alphabetically",
      "By recent activity ✓",
    ]);

    await choose("Channel options", "Alphabetically");
    expect(sectionLabels("Channels")).toEqual(["general", "launches", "random"]);
    expect(window.localStorage.getItem(sectionSortStorageKey(1, 7))).toBeNull();
  });

  it("moves a channel to the top live when a message arrives, not when it is unread", async () => {
    await render();
    await choose("Channel options", "By recent activity");
    // launches has 2 unread, yet random's message is the latest
    expect(sectionLabels("Channels")).toEqual(["random", "launches", "general"]);

    await message("new_message", 3);
    expect(sectionLabels("Channels")).toEqual(["general", "random", "launches"]);

    // The user's own message counts too
    await message("own_message", 4);
    expect(sectionLabels("Channels")).toEqual(["launches", "general", "random"]);

    // So does a rise in unread, as a muted channel gets no message event
    await receive({ 3: 0, 4: 2, 5: 1, 6: 0, 20: 0, 21: 0, 22: 0 });
    expect(sectionLabels("Channels")).toEqual(["random", "launches", "general"]);

    // Alphabetically, nothing moves
    await choose("Channel options", "Alphabetically");
    await message("new_message", 5);
    expect(sectionLabels("Channels")).toEqual(["general", "launches", "random"]);
  });

  it("sorts Starred by recent activity across channels and DMs", async () => {
    mockDirectMessages[1] = { ...mockDirectMessages[1], starred: true };
    await render();
    // Channels before DMs, A–Z
    expect(sectionLabels("Starred")).toEqual(["watercooler", "Bea"]);

    await choose("Starred options", "By recent activity");
    // watercooler never had a message
    expect(sectionLabels("Starred")).toEqual(["Bea", "watercooler"]);
    expect(JSON.parse(window.localStorage.getItem(sectionSortStorageKey(1, 7))!)).toEqual({
      starred: "recent",
    });

    await message("new_message", 6);
    expect(sectionLabels("Starred")).toEqual(["watercooler", "Bea"]);
    // Channels stay A–Z
    expect(sectionLabels("Channels")).toEqual(["general", "launches", "random"]);
  });
});
