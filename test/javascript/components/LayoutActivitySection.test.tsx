/**
 * The sidebar's Activity section folds like a custom section, shows its
 * mentions and unread on the header while folded, and stays as the user left
 * it after a reload: per user and organization, on this device (PCORE-797).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { threadsService } from "../../../app/javascript/react/lib/services/threads";
import { activitySectionStorageKey } from "../../../app/javascript/react/lib/hooks/useActivitySectionCollapsed";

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

let mockOrganization = { id: 7, name: "Org" };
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

const mockChannels = [{ id: 3, name: "general", organization_id: 7 }];
jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({ data: mockChannels, isLoading: false }),
  useDirectMessages: () => ({ data: [], isLoading: false }),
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

describe("sidebar Activity section", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    mockUser = { id: 1, name: "Ada" };
    mockOrganization = { id: 7, name: "Org" };
    mockNotifications = { unreadCounts: {}, organizationCounts: {}, mentionCounts: {} };
    unread.mockReset();
    unread.mockResolvedValue({ unread_threads: 0 });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

  const tree = () => (
    <QueryClientProvider client={new QueryClient()}>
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

  // A reload: the whole app mounts afresh, only localStorage carries over
  const reload = async () => {
    act(() => root.unmount());
    root = createRoot(container);
    await render();
  };

  const toggle = () =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("nav button[aria-expanded]")).find(
      (button) => button.textContent?.startsWith("Activity")
    )!;
  const labels = () =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).map((a) =>
      a.textContent?.trim()
    );
  const click = async () => {
    await act(async () => toggle().click());
    await settle();
  };

  it("is expanded by default and collapses and expands from its header", async () => {
    await render();

    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(labels()).toEqual(expect.arrayContaining(["Home", "Unreads", "Saved", "Drafts"]));

    await click();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    // The phone-only Home row goes with the rest
    expect(labels()).not.toContain("Home");
    expect(labels()).not.toContain("Unreads");
    expect(labels()).not.toContain("Saved");
    // Channels are untouched
    expect(labels()).toContain("general");

    await click();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(labels()).toContain("Unreads");
  });

  it("remembers the state across a reload", async () => {
    await render();
    await click();
    expect(window.localStorage.getItem(activitySectionStorageKey(1, 7))).toBe("1");

    await reload();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(labels()).not.toContain("Unreads");

    await click();
    await reload();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(labels()).toContain("Unreads");
  });

  it("keeps the state per user and organization", async () => {
    window.localStorage.setItem(activitySectionStorageKey(1, 7), "1");

    mockOrganization = { id: 8, name: "Other" };
    await render();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");

    mockOrganization = { id: 7, name: "Org" };
    mockUser = { id: 2, name: "Bea" };
    await reload();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");

    mockUser = { id: 1, name: "Ada" };
    await reload();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
  });

  it("shows mentions as a badge and unread as bold on the header while collapsed", async () => {
    mockNotifications = {
      unreadCounts: { 3: 4 },
      organizationCounts: { 7: 4 },
      mentionCounts: { 3: 2 },
    };
    unread.mockResolvedValue({ unread_threads: 1, unread_mentions: 1 });
    await render();

    // Expanded, the rows carry the numbers, not the header
    expect(toggle().textContent).toBe("Activity");

    await click();
    expect(toggle().textContent).toBe("Activity3 mentions");
    expect(toggle().querySelector("[data-section-unread]")?.textContent).toBe("Activity");
  });

  it("goes bold, with no badge, for threads with new replies alone", async () => {
    unread.mockResolvedValue({ unread_threads: 2 });
    window.localStorage.setItem(activitySectionStorageKey(1, 7), "1");
    await render();

    expect(toggle().textContent).toBe("Activity");
    expect(toggle().querySelector("[data-section-unread]")).not.toBeNull();
  });

  it("is plain while collapsed with nothing new", async () => {
    window.localStorage.setItem(activitySectionStorageKey(1, 7), "1");
    await render();

    expect(toggle().textContent).toBe("Activity");
    expect(toggle().querySelector("[data-section-unread]")).toBeNull();
  });
});
