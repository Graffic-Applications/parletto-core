/**
 * PCORE-757: on a phone the top bar's bell is Slack's Activity. Its number is
 * unread mentions in the organization's channels, threads with unread
 * replies and pending invitations together, and it opens
 * /organizations/:id/activity: invitations on top when there are any, then
 * mentions, thread replies and reactions, newest first.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InboxBell } from "../../../app/javascript/react/components/layout/InboxBell";
import { ActivityPage, mergeFeed } from "../../../app/javascript/react/components/pages/ActivityPage";
import { activityService, ActivityItem } from "../../../app/javascript/react/lib/services/activity";
import { threadsService, ThreadSummary } from "../../../app/javascript/react/lib/services/threads";
import { inboxService, InboxNotification } from "../../../app/javascript/react/lib/services/inbox";

jest.mock("sonner", () => ({
  toast: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn(), dismiss: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/services/activity", () => ({
  activityService: { list: jest.fn() },
}));
jest.mock("../../../app/javascript/react/lib/services/threads", () => ({
  threadsService: { list: jest.fn(), unread: jest.fn() },
}));
jest.mock("../../../app/javascript/react/lib/services/inbox", () => ({
  inboxService: { list: jest.fn(), markRead: jest.fn(), accept: jest.fn(), decline: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ivy" } }),
}));

const mockOrganization = { id: 7, name: "Acme" };
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: mockOrganization, refreshOrganizations: jest.fn() }),
}));

// Mentions in this organization's channels: 3 in #general, 1 in #random.
// Channel 99 is another organization's, so not counted
let mockMentionCounts: Record<number, number> = {};
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ mentionCounts: mockMentionCounts }),
  useNotificationSubscription: () => {},
}));
jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({ data: [{ id: 1 }, { id: 2 }] }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const activity = activityService as jest.Mocked<typeof activityService>;
const threads = threadsService as jest.Mocked<typeof threadsService>;
const inbox = inboxService as jest.Mocked<typeof inboxService>;

const channel = { id: 1, name: "general", kind: "public_channel" as const };

const mention = (id: number, at: string, text: string): ActivityItem => ({
  kind: "mention",
  id,
  created_at: at,
  user: { id: 2, name: "Bo" },
  message: { id: id * 10, thread_root_id: null, content: text, created_at: at, channel },
});

const reaction = (id: number, at: string): ActivityItem => ({
  kind: "reaction",
  id,
  created_at: at,
  emoji: "🎉",
  user: { id: 3, name: "Cy" },
  message: { id: id * 10, thread_root_id: null, content: "My message", created_at: at, channel },
});

const thread = (id: number, at: string, newReplies: number, replierId = 2): ThreadSummary => ({
  id,
  channel,
  root: { id, excerpt: "The root", created_at: at, user: { id: 1, name: "Ivy" } },
  last_reply: { id: id + 1, excerpt: `Reply in ${id}`, created_at: at, user: { id: replierId, name: "Di" } },
  reply_count: 2,
  new_reply_count: newReplies,
  first_new_reply_id: newReplies > 0 ? id + 1 : null,
  replies_open: true,
});

const invitation: InboxNotification = {
  id: 5,
  kind: "organization_invitation",
  read: true,
  created_at: "2026-12-14T10:00:00Z",
  invitation: {
    id: 50,
    role: "member",
    expires_at: "2026-12-21T10:00:00Z",
    invited_by_name: "Olive Owner",
    organization: { id: 500, name: "Beta", member_count: 3 },
  },
};

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("the phone's Activity bell", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={["/organizations/7"]}>
            <InboxBell variant="mobile" />
            <Routes>
              <Route path="/organizations/:organizationId" element={<div data-home />} />
              <Route path="/organizations/:organizationId/activity" element={<ActivityPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flush();
    await flush();
  };

  const bell = () => container.querySelector<HTMLAnchorElement>("a[data-inbox-bell]")!;
  const badge = () => bell().querySelector("[data-inbox-unread-count]")?.textContent ?? null;
  const rows = () =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("[data-activity-kind]")).map(
      (row) => `${row.dataset.activityKind}:${row.getAttribute("href")}`,
    );

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    jest.clearAllMocks();
    mockMentionCounts = { 1: 3, 2: 1, 99: 5 };
    threads.unread.mockResolvedValue({ unread_threads: 2, unread_mentions: 1 });
    inbox.list.mockResolvedValue({ notifications: [invitation], unread_count: 0 });
    inbox.markRead.mockResolvedValue({ unread_count: 0 });
    activity.list.mockResolvedValue({ items: [], has_more: false, next_before: null });
    threads.list.mockResolvedValue({ threads: [], page: 1, has_more: false });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("counts unread mentions, threads with unread replies and pending invitations", async () => {
    await render();
    // 3 + 1 mentions here, 2 threads, 1 invitation
    expect(badge()).toBe("7");
    expect(bell().getAttribute("aria-label")).toBe("Activity, 7 unread");
    expect(bell().getAttribute("href")).toBe("/organizations/7/activity");
  });

  it("shows no number when there is nothing new", async () => {
    mockMentionCounts = { 99: 5 };
    threads.unread.mockResolvedValue({ unread_threads: 0, unread_mentions: 0 });
    inbox.list.mockResolvedValue({ notifications: [], unread_count: 0 });
    await render();
    expect(badge()).toBeNull();
    expect(bell().getAttribute("aria-label")).toBe("Activity");
  });

  it("opens Activity: invitations on top, then mentions, thread replies and reactions newest first", async () => {
    activity.list.mockResolvedValue({
      items: [reaction(2, "2026-12-26T09:00:00Z"), mention(1, "2026-12-26T07:00:00Z", "Hi @Ivy")],
      has_more: false,
      next_before: null,
    });
    threads.list.mockResolvedValue({
      threads: [
        thread(300, "2026-12-26T08:00:00Z", 1),
        // Ivy's own reply is the newest: nothing to see
        thread(400, "2026-12-26T10:00:00Z", 0, 1),
      ],
      page: 1,
      has_more: false,
    });
    await render();
    await act(async () => bell().click());
    await flush();
    await flush();

    expect(container.querySelector("[data-activity-page]")).not.toBeNull();
    expect(activity.list).toHaveBeenCalledWith("all", undefined);
    expect(container.querySelector("[data-inbox-notification='5']")?.textContent).toContain(
      "Olive Owner invited you to join Beta",
    );
    expect(rows()).toEqual([
      "reaction:/organizations/7/channels/1?message=20",
      // The thread opens on its first new reply
      "thread:/organizations/7/channels/1/threads/300?message=301",
      "mention:/organizations/7/channels/1?message=10",
    ]);
    expect(container.textContent).toContain("1 new reply");
  });

  it("leaves the invitations section out without any", async () => {
    inbox.list.mockResolvedValue({ notifications: [], unread_count: 0 });
    await render();
    await act(async () => bell().click());
    await flush();
    expect(container.querySelector("[data-inbox-notification]")).toBeNull();
    expect(container.textContent).toContain("No activity yet.");
  });
});

describe("mergeFeed", () => {
  it("holds back items older than what a feed with more pages has loaded", () => {
    const feed = mergeFeed(
      { items: [mention(1, "2026-12-26T09:00:00Z", "a"), mention(2, "2026-12-26T05:00:00Z", "b")], hasMore: false },
      { items: [thread(10, "2026-12-26T08:00:00Z", 0)], hasMore: true },
    );
    // The threads' next page may have one from 05:00 to 08:00
    expect(feed.map((item) => item.key)).toEqual(["mention-1", "thread-10"]);
  });
});
