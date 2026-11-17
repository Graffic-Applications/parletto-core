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
});
