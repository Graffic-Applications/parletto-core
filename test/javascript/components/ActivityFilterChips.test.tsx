/**
 * PCORE-881: Activity's filter chips, as Slack's Activity tab. All (the
 * default), Mentions, Threads, Reactions and Invitations, tabs moved
 * between with the arrow keys, the choice kept per user and organization
 * in localStorage. Mentions and Reactions ask /api/v1/activity for that
 * type, so its pages stay right.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ActivityPage } from "../../../app/javascript/react/components/pages/ActivityPage";
import { activityFilterStorageKey } from "../../../app/javascript/react/lib/hooks/useActivityFilter";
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

const items = [reaction(2, "2026-12-26T09:00:00Z"), mention(1, "2026-12-26T07:00:00Z", "Hi @Ivy")];

describe("Activity's filter chips", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MemoryRouter initialEntries={["/organizations/7/activity"]}>
            <ActivityPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flush();
    await flush();
  };
  const remount = async () => {
    act(() => root.unmount());
    root = createRoot(container);
    await render();
  };

  const chips = () => Array.from(container.querySelectorAll<HTMLButtonElement>("[role='tab']"));
  const chip = (label: string) => chips().find((c) => c.textContent === label)!;
  const selected = () => chips().filter((c) => c.getAttribute("aria-selected") === "true").map((c) => c.textContent);
  const kinds = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-activity-kind]")).map((row) => row.dataset.activityKind);
  const invitationShown = () => container.querySelector("[data-inbox-notification='5']") !== null;
  const pick = async (label: string) => {
    await act(async () => chip(label).click());
    await flush();
    await flush();
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    jest.clearAllMocks();
    localStorage.clear();
    mockMentionCounts = {};
    threads.unread.mockResolvedValue({ unread_threads: 0, unread_mentions: 0 });
    inbox.list.mockResolvedValue({ notifications: [invitation], unread_count: 0 });
    inbox.markRead.mockResolvedValue({ unread_count: 0 });
    // The server filters by type
    activity.list.mockImplementation(async (type) => ({
      items: items.filter((item) => type === "all" || `${item.kind}s` === type),
      has_more: false,
      next_before: null,
    }));
    threads.list.mockResolvedValue({ threads: [thread(300, "2026-12-26T08:00:00Z", 1)], page: 1, has_more: false });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the five chips, All selected, and the whole feed", async () => {
    await render();
    expect(container.querySelector("[role='tablist']")?.getAttribute("aria-label")).toBe("Filter activity");
    expect(chips().map((c) => c.textContent)).toEqual(["All", "Mentions", "Threads", "Reactions", "Invitations"]);
    expect(selected()).toEqual(["All"]);
    expect(chip("All").tabIndex).toBe(0);
    expect(chip("Mentions").tabIndex).toBe(-1);
    expect(kinds()).toEqual(["reaction", "thread", "mention"]);
    expect(invitationShown()).toBe(true);
    expect(activity.list).toHaveBeenCalledWith("all", undefined);
  });

  it("narrows the feed to the chip's kind", async () => {
    await render();

    await pick("Mentions");
    expect(selected()).toEqual(["Mentions"]);
    expect(activity.list).toHaveBeenCalledWith("mentions", undefined);
    expect(kinds()).toEqual(["mention"]);
    expect(invitationShown()).toBe(false);

    await pick("Threads");
    expect(kinds()).toEqual(["thread"]);
    expect(container.textContent).toContain("1 new reply");

    await pick("Reactions");
    expect(activity.list).toHaveBeenCalledWith("reactions", undefined);
    expect(kinds()).toEqual(["reaction"]);

    await pick("Invitations");
    expect(kinds()).toEqual([]);
    expect(invitationShown()).toBe(true);
  });

  it("says what each chip shows when it has nothing", async () => {
    activity.list.mockResolvedValue({ items: [], has_more: false, next_before: null });
    threads.list.mockResolvedValue({ threads: [], page: 1, has_more: false });
    inbox.list.mockResolvedValue({ notifications: [], unread_count: 0 });
    await render();
    expect(container.textContent).toContain("No activity yet.");
    await pick("Mentions");
    expect(container.textContent).toContain("No mentions yet.");
    await pick("Threads");
    expect(container.textContent).toContain("No thread replies yet.");
    await pick("Reactions");
    expect(container.textContent).toContain("No reactions yet.");
    await pick("Invitations");
    expect(container.textContent).toContain("No invitations.");
  });

  it("only asks for older pages of the feed the chip shows", async () => {
    activity.list.mockImplementation(async (type, before) => ({
      items: before ? [] : items.filter((item) => `${item.kind}s` === type || type === "all"),
      has_more: !before,
      next_before: before ? null : "cursor",
    }));
    threads.list.mockResolvedValue({ threads: [thread(300, "2026-12-26T08:00:00Z", 1)], page: 1, has_more: true });
    await render();
    await pick("Mentions");
    const loadOlder = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Load older")!;
    await act(async () => loadOlder.click());
    await flush();
    expect(activity.list).toHaveBeenCalledWith("mentions", "cursor");
    expect(threads.list).toHaveBeenCalledTimes(1);
  });

  it("keeps the chosen chip on the device across a remount", async () => {
    await render();
    await pick("Reactions");
    expect(localStorage.getItem(activityFilterStorageKey(1, 7))).toBe("reactions");

    await remount();
    expect(selected()).toEqual(["Reactions"]);
    expect(kinds()).toEqual(["reaction"]);

    // All is the default: nothing stored
    await pick("All");
    expect(localStorage.getItem(activityFilterStorageKey(1, 7))).toBeNull();
  });

  it("ignores a stored value that isn't a chip", async () => {
    localStorage.setItem(activityFilterStorageKey(1, 7), "apps");
    await render();
    expect(selected()).toEqual(["All"]);
  });

  it("moves between chips with the arrow keys, Home and End", async () => {
    await render();
    const press = async (key: string) => {
      await act(async () => {
        (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
      await flush();
    };
    act(() => chip("All").focus());

    await press("ArrowRight");
    expect(selected()).toEqual(["Mentions"]);
    expect(document.activeElement).toBe(chip("Mentions"));

    await press("ArrowLeft");
    await press("ArrowLeft");
    // Wraps around
    expect(selected()).toEqual(["Invitations"]);
    expect(document.activeElement).toBe(chip("Invitations"));

    await press("Home");
    expect(selected()).toEqual(["All"]);
    await press("End");
    expect(selected()).toEqual(["Invitations"]);
  });
});
