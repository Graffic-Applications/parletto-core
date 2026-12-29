/**
 * The Threads page lists the threads the user started or replied
 * to, each linking to its newest reply in the thread, with "N new replies".
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  ThreadsPage,
  THREADS_EMPTY,
} from "../../../app/javascript/react/components/pages/ThreadsPage";
import { threadsService } from "../../../app/javascript/react/lib/services/threads";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import { holdKeyboardForThreadReply } from "../../../app/javascript/react/lib/utils/threadReplyFocus";
import { toast } from "sonner";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";

jest.mock("../../../app/javascript/react/lib/services/threads", () => ({
  threadsService: { list: jest.fn(), unread: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" } }),
}));

// The page's latest handler, as the real hook keeps it in a ref
let mockHandler: ((data: NotificationData) => void) | undefined;
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    mockHandler = handler;
  },
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    markRead: jest.fn(() => Promise.resolve({})),
    followThread: jest.fn(() => Promise.resolve({ success: true, following: true, muted: false })),
    unfollowThread: jest.fn(() => Promise.resolve({ success: true, following: false, muted: false })),
    toggleThreadMute: jest.fn((_c: number, _m: number, muted?: boolean) =>
      Promise.resolve({ success: true, muted: !!muted })
    ),
  },
}));

jest.mock("sonner", () => ({
  toast: Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 9 } }),
}));

// The real composer is Trix; the system test drives it. This one sends a
// reply on click.
jest.mock(
  "../../../app/javascript/react/components/messages/ThreadPanel/ThreadReplyForm",
  () => ({
    ThreadReplyForm: (props: {
      rootMessageId: number;
      channelId: number;
      userId?: number;
      onReplyAdded: (message: { id: number }) => void;
    }) => (
      <button
        type="button"
        data-reply-form={`${props.channelId}/${props.rootMessageId}/${props.userId}`}
        onClick={() => props.onReplyAdded({ id: 99 })}
      >
        Send
      </button>
    ),
  })
);

jest.mock("../../../app/javascript/react/lib/utils/threadReplyFocus", () => ({
  holdKeyboardForThreadReply: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = threadsService.list as jest.Mock;

const message = (id: number, excerpt: string, name: string) => ({
  id,
  excerpt,
  created_at: new Date().toISOString(),
  user: { id: id, name },
});

const thread = (id: number, overrides = {}) => ({
  id,
  channel: { id: 3, name: "general", kind: "public_channel" },
  root: message(id, `Root ${id}`, "Ada"),
  last_reply: message(id * 10, `Reply to ${id}`, "Grace"),
  reply_count: 2,
  new_reply_count: 0,
  first_new_reply_id: null,
  replies_open: true,
  muted: false,
  ...overrides,
});

describe("ThreadsPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

  const render = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/organizations/7/threads"]}>
            <ThreadsPage />
          </MemoryRouter>
        </QueryClientProvider>
      )
    );
    await settle();
  };

  const rows = () => Array.from(container.querySelectorAll("[data-thread-row]"));

  beforeEach(() => {
    mockHandler = undefined;
    list.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lists threads in the server's order, each opening its first new reply or its newest", async () => {
    list.mockResolvedValue({
      threads: [
        thread(1, { new_reply_count: 1, reply_count: 1, first_new_reply_id: 10 }),
        thread(2, {
          channel: { id: 5, name: "Grace", kind: "direct_message" },
          new_reply_count: 3,
          first_new_reply_id: 17,
        }),
        thread(4, { root: message(4, "", "Ada") }),
      ],
      page: 1,
      has_more: false,
    });
    await render();

    expect(rows().map((row) => row.getAttribute("data-thread-row"))).toEqual(["1", "2", "4"]);
    const hrefs = rows().map((row) => row.querySelector("a")?.getAttribute("href"));
    expect(hrefs).toEqual([
      "/organizations/7/channels/3/threads/1?message=10",
      "/organizations/7/channels/5/threads/2?message=17",
      "/organizations/7/channels/3/threads/4?message=40",
    ]);

    const [first, second, third] = rows().map((row) => row.textContent);
    expect(first).toContain("#general");
    expect(first).toContain("1 reply");
    expect(first).toContain("1 new reply");
    expect(first).toContain("Ada: Root 1");
    expect(first).toContain("Grace");
    expect(first).toContain("Reply to 1");
    expect(second).toContain("3 new replies");
    expect(second).not.toContain("#Grace");
    expect(third).not.toContain("new repl");
    expect(third).toContain("(attachment)");
    // A "New" divider before the reply of a thread with new replies only
    const dividers = rows().map((row) => !!row.querySelector("[data-thread-new-divider]"));
    expect(dividers).toEqual([true, true, false]);
    expect(list).toHaveBeenCalledWith(1);
  });

  it("loads the next page on demand", async () => {
    list
      .mockResolvedValueOnce({ threads: [thread(1)], page: 1, has_more: true })
      .mockResolvedValueOnce({ threads: [thread(1), thread(2)], page: 2, has_more: false });
    await render();

    const more = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Load more threads"
    );
    await act(async () => more?.click());
    await settle();

    expect(list).toHaveBeenLastCalledWith(2);
    // A thread that moved between pages shows once
    expect(rows().map((row) => row.getAttribute("data-thread-row"))).toEqual(["1", "2"]);
    expect(container.textContent).not.toContain("Load more threads");
  });

  it("fetches again on thread activity from the cable", async () => {
    list.mockResolvedValue({ threads: [thread(1)], page: 1, has_more: false });
    await render();
    expect(list).toHaveBeenCalledTimes(1);

    list.mockResolvedValue({
      threads: [thread(1, { new_reply_count: 1 })],
      page: 1,
      has_more: false,
    });
    await act(async () =>
      mockHandler?.({ type: "thread_reply", root_message_id: 1 })
    );
    await settle();

    expect(list).toHaveBeenCalledTimes(2);
    expect(rows()[0].textContent).toContain("1 new reply");

    await act(async () => mockHandler?.({ type: "new_message" }));
    await settle();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("shows the empty state without threads", async () => {
    list.mockResolvedValue({ threads: [], page: 1, has_more: false });
    await render();

    expect(rows()).toHaveLength(0);
    expect(container.textContent).toContain(THREADS_EMPTY);
  });

  it("replies to a thread in place: one row's composer at a time, the row fetched again after", async () => {
    list.mockResolvedValue({
      threads: [
        thread(1),
        thread(2, { new_reply_count: 1, first_new_reply_id: 20 }),
        thread(3, { replies_open: false }),
      ],
      page: 1,
      has_more: false,
    });
    await render();

    const replyField = (row: Element) =>
      row.querySelector<HTMLButtonElement>("button[data-thread-row-reply]");
    // No "Reply…" where the thread takes no replies, and no editor until asked
    expect(rows().map((row) => replyField(row)?.textContent ?? null)).toEqual([
      "Reply…",
      "Reply…",
      null,
    ]);
    expect(container.querySelector("[data-reply-form]")).toBeNull();
    // Outside the row's link, which a form can't sit in
    expect(rows()[0].querySelector("a [data-thread-row-reply]")).toBeNull();

    await act(async () => replyField(rows()[0])?.click());
    expect(holdKeyboardForThreadReply).toHaveBeenCalledWith(1);
    expect(rows()[0].querySelector("[data-reply-form]")?.getAttribute("data-reply-form")).toBe(
      "3/1/9"
    );

    await act(async () => replyField(rows()[1])?.click());
    expect(rows()[0].querySelector("[data-reply-form]")).toBeNull();
    expect(rows()[1].querySelector("[data-reply-form]")).not.toBeNull();

    list.mockResolvedValue({
      threads: [
        thread(2, { last_reply: message(99, "Sent from the list", "Me"), reply_count: 3 }),
        thread(1),
        thread(3, { replies_open: false }),
      ],
      page: 1,
      has_more: false,
    });
    await act(async () => rows()[1].querySelector<HTMLButtonElement>("[data-reply-form]")?.click());
    await settle();

    // Replying reads the thread, as opening it does
    expect(messagesService.markRead).toHaveBeenCalledWith(3, 2);
    expect(list).toHaveBeenCalledTimes(2);
    expect(rows()[0].getAttribute("data-thread-row")).toBe("2");
    expect(rows()[0].textContent).toContain("Sent from the list");
    // The composer stays open on the row for another reply
    expect(rows()[0].querySelector("[data-reply-form]")).not.toBeNull();
  });

  describe("a row's actions (PCORE-871)", () => {
    const originalMatchMedia = window.matchMedia;
    const onPhone = () => {
      window.matchMedia = jest.fn().mockImplementation((query: string) => ({
        matches: query.includes("max-width"),
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        addListener: jest.fn(),
        removeListener: jest.fn(),
      }));
    };

    beforeEach(() => {
      jest.clearAllMocks();
      list.mockResolvedValue({
        threads: [thread(1), thread(2, { new_reply_count: 2, first_new_reply_id: 20 })],
        page: 1,
        has_more: false,
      });
    });

    afterEach(() => {
      window.matchMedia = originalMatchMedia;
    });

    const more = (row: Element) =>
      row.querySelector<HTMLButtonElement>("[data-thread-row-more] button")!;
    const menu = () => document.querySelector<HTMLElement>("[role='menu']");
    const menuItems = () =>
      Array.from(menu()?.querySelectorAll<HTMLButtonElement>("[role='menuitem']") ?? []);
    const choose = async (label: string) => {
      await act(async () => menuItems().find((item) => item.textContent === label)?.click());
      await settle();
    };
    const openMenu = async (row: Element) => {
      await act(async () => more(row).click());
    };

    it("opens a menu from the row's … button, outside the link, and Escape closes it", async () => {
      await render();

      const button = more(rows()[0]);
      expect(button.getAttribute("aria-label")).toBe("Thread in #general options");
      expect(rows()[0].querySelector("a [data-thread-row-more]")).toBeNull();

      await openMenu(rows()[0]);
      // Nothing new to read in the first, no "Mark unread" at all
      expect(menuItems().map((item) => item.textContent)).toEqual([
        "Turn off thread notifications",
        "Unfollow thread",
      ]);
      expect(document.activeElement).toBe(menuItems()[0]);

      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(menu()).toBeNull();
      expect(document.activeElement).toBe(button);

      await openMenu(rows()[1]);
      expect(menuItems().map((item) => item.textContent)).toEqual([
        "Mark as read",
        "Turn off thread notifications",
        "Unfollow thread",
      ]);
    });

    it("unfollows: the row goes at once and stays gone, and Undo follows it again", async () => {
      await render();
      await openMenu(rows()[0]);
      await choose("Unfollow thread");

      expect(messagesService.unfollowThread).toHaveBeenCalledWith(3, 1);
      expect(rows().map((row) => row.getAttribute("data-thread-row"))).toEqual(["2"]);

      // A fetch from the cable that still has it doesn't bring it back
      await act(async () => mockHandler?.({ type: "thread_reply", root_message_id: 2 }));
      await settle();
      expect(rows().map((row) => row.getAttribute("data-thread-row"))).toEqual(["2"]);

      const [message, options] = (toast as unknown as jest.Mock).mock.calls[0];
      expect(message).toBe("Unfollowed thread");
      expect(options.action.label).toBe("Undo");

      await act(async () => options.action.onClick());
      await settle();
      expect(messagesService.followThread).toHaveBeenCalledWith(3, 1);
      expect(rows().map((row) => row.getAttribute("data-thread-row"))).toEqual(["1", "2"]);
    });

    it("puts the row back when the unfollow fails", async () => {
      (messagesService.unfollowThread as jest.Mock).mockRejectedValueOnce(new Error("offline"));
      jest.spyOn(console, "error").mockImplementation(() => {});
      await render();
      await openMenu(rows()[0]);
      await choose("Unfollow thread");

      expect(rows().map((row) => row.getAttribute("data-thread-row"))).toEqual(["1", "2"]);
      expect(toast.error).toHaveBeenCalledWith("Couldn't unfollow the thread");
    });

    it("marks a thread read without opening it", async () => {
      await render();
      await openMenu(rows()[1]);
      list.mockResolvedValue({ threads: [thread(1), thread(2)], page: 1, has_more: false });
      await choose("Mark as read");

      expect(messagesService.markRead).toHaveBeenCalledWith(3, 2);
      expect(rows()[1].textContent).not.toContain("new repl");
      expect(rows()[1].querySelector("[data-thread-new-divider]")).toBeNull();
    });

    it("turns the thread's notifications off and on", async () => {
      list.mockResolvedValue({ threads: [thread(1, { muted: true })], page: 1, has_more: false });
      await render();
      await openMenu(rows()[0]);
      await choose("Turn on thread notifications");

      expect(messagesService.toggleThreadMute).toHaveBeenCalledWith(3, 1, false);
      await openMenu(rows()[0]);
      expect(menuItems()[0].textContent).toBe("Turn off thread notifications");
    });

    it("on a phone, a long press on the row or a tap on … opens the actions sheet", async () => {
      onPhone();
      await render();
      const sheet = () => document.querySelector<HTMLElement>("[data-thread-actions]");

      const link = rows()[1].querySelector("a")!;
      const point = { clientX: 30, clientY: 100 };
      const touch = (type: string) =>
        act(() => {
          link.dispatchEvent(
            Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
              touches: type === "touchend" ? [] : [point],
              changedTouches: [point],
            })
          );
        });
      touch("touchstart");
      await act(async () => new Promise((resolve) => setTimeout(resolve, 600)));
      touch("touchend");
      await settle();

      expect(sheet()?.getAttribute("role")).toBe("dialog");
      expect(sheet()?.textContent).toContain("Thread in #general");
      const labels = Array.from(sheet()!.querySelectorAll("button")).map(
        (b) => b.getAttribute("aria-label") ?? b.textContent
      );
      expect(labels).toEqual([
        "Close",
        "Mark as read",
        "Turn off thread notifications",
        "Unfollow thread",
      ]);

      const unfollow = Array.from(sheet()!.querySelectorAll("button")).find(
        (b) => b.textContent === "Unfollow thread"
      );
      // A real tap: its touchstart ends the guard against the long press's click
      await act(async () => {
        unfollow?.dispatchEvent(new Event("touchstart", { bubbles: true }));
        unfollow?.click();
      });
      await settle();
      expect(messagesService.unfollowThread).toHaveBeenCalledWith(3, 2);
      expect(rows().map((row) => row.getAttribute("data-thread-row"))).toEqual(["1"]);

      await act(async () => more(rows()[0]).click());
      await settle();
      expect(sheet()?.textContent).toContain("Unfollow thread");
      // No desktop menu on a phone
      expect(menu()).toBeNull();
    });
  });
});
