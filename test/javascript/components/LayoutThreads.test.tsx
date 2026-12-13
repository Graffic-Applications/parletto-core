/**
 * The sidebar's Threads entry, after Drafts, bold with a dot while a
 * thread the user is in has new replies, kept current over the cable.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { threadsService } from "../../../app/javascript/react/lib/services/threads";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";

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

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" }, loading: false }),
}));

const mockHandlers = new Set<(data: NotificationData) => void>();
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ unreadCounts: {}, organizationCounts: {} }),
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    mockHandlers.add(handler);
  },
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({ data: [], isLoading: false }),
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

describe("sidebar Threads entry", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockHandlers.clear();
    unread.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

  const render = async () => {
    await act(async () => {
      root.render(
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
    });
    await settle();
  };

  const labels = () =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).map((a) =>
      a.textContent?.trim()
    );
  const threads = () =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).find((a) =>
      a.textContent?.startsWith("Threads")
    )!;
  const cable = async (data: NotificationData) => {
    await act(async () => mockHandlers.forEach((handler) => handler(data)));
    await settle();
  };

  it("comes after Drafts, opens the Threads page and counts the threads with new replies", async () => {
    unread.mockResolvedValue({ unread_threads: 2 });
    await render();

    const order = labels();
    expect(order.indexOf("Drafts")).toBeLessThan(order.findIndex((l) => l?.startsWith("Threads")));
    expect(threads().getAttribute("href")).toBe("/organizations/7/threads");
    expect(threads().querySelector("[data-threads-count]")?.textContent).toBe(
      "2 threads with new replies"
    );
    expect(threads().querySelector("[data-sidebar-unread]")?.textContent).toBe("Threads");
  });

  it("reads one thread in the singular and caps the count at 99+", async () => {
    unread.mockResolvedValue({ unread_threads: 1 });
    await render();
    expect(threads().querySelector("[data-threads-count]")?.textContent).toBe(
      "1 thread with new replies"
    );

    unread.mockResolvedValue({ unread_threads: 120 });
    await cable({ type: "thread_reply", root_message_id: 9, channel_id: 3 });
    expect(threads().querySelector("[data-threads-count]")?.textContent).toBe(
      "99+ threads with new replies"
    );
  });

  it("counts the new replies that mention the user instead of the threads", async () => {
    unread.mockResolvedValue({ unread_threads: 2, unread_mentions: 3 });
    await render();

    expect(threads().querySelector("[data-sidebar-unread]")).not.toBeNull();
    expect(threads().querySelector("[data-threads-count]")).toBeNull();
    expect(threads().querySelector("[data-threads-mentions]")?.textContent).toBe(
      "3 new replies mention you"
    );
  });

  it("is not bold and shows no 0 badge without new replies", async () => {
    unread.mockResolvedValue({ unread_threads: 0, unread_mentions: 0 });
    await render();

    expect(threads().querySelector("[data-sidebar-unread]")).toBeNull();
    expect(threads().querySelector("[data-threads-mentions]")).toBeNull();
    expect(threads().querySelector("[data-threads-count]")).toBeNull();
    expect(threads().textContent).toBe("Threads");
  });

  it("refetches on thread activity from the cable, and drops the count once read", async () => {
    unread.mockResolvedValue({ unread_threads: 0 });
    await render();
    expect(threads().querySelector("[data-threads-count]")).toBeNull();

    unread.mockResolvedValue({ unread_threads: 1 });
    await cable({ type: "thread_reply", root_message_id: 9, channel_id: 3 });
    expect(threads().querySelector("[data-threads-count]")).not.toBeNull();

    // Unrelated messages don't refetch
    const calls = unread.mock.calls.length;
    await cable({ type: "presence", channel_id: 3 });
    expect(unread.mock.calls.length).toBe(calls);

    unread.mockResolvedValue({ unread_threads: 0 });
    await cable({ type: "thread_unread_counts", root_message_id: 9, unread_count: 0 });
    expect(threads().querySelector("[data-threads-count]")).toBeNull();
    expect(threads().querySelector("[data-sidebar-unread]")).toBeNull();
  });

  // A thread opened from a notification is marked read before the first
  // subscription, whose thread_unread_counts is lost (PCORE-582)
  it("refetches once the cable first connects", async () => {
    unread.mockResolvedValue({ unread_threads: 1 });
    await render();
    expect(threads().querySelector("[data-threads-count]")).not.toBeNull();

    unread.mockResolvedValue({ unread_threads: 0 });
    await cable({ type: "connected" });
    expect(threads().querySelector("[data-threads-count]")).toBeNull();
    expect(threads().querySelector("[data-sidebar-unread]")).toBeNull();
  });
});
