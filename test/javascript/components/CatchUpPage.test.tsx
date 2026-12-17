/**
 * Catch up walks the unread channels and DMs one card at a time: Mark as
 * read marks the channel read up to the newest message shown (the whole
 * channel past the cap) and moves on, Keep unread only moves on, by button,
 * arrow key or swipe, ending with "You're all caught up".
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  CatchUpPage,
  CAUGHT_UP,
  SWIPE_THRESHOLD,
} from "../../../app/javascript/react/components/pages/CatchUpPage";
import { unreadsService } from "../../../app/javascript/react/lib/services/unreads";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

jest.mock("../../../app/javascript/react/lib/services/unreads", () => ({
  unreadsService: { list: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { markReadUpTo: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" } }),
}));

const mockMarkAsRead = jest.fn();
const mockReleaseUnreadHold = jest.fn();
const mockApplyUnreadCounts = jest.fn();
let mockUnreadCounts: Record<number, number> = {};
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({
    unreadCounts: mockUnreadCounts,
    markAsRead: mockMarkAsRead,
    releaseUnreadHold: mockReleaseUnreadHold,
    applyUnreadCounts: mockApplyUnreadCounts,
  }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = unreadsService.list as jest.Mock;
const markReadUpTo = channelsService.markReadUpTo as jest.Mock;

const message = (id: number, excerpt: string) => ({
  id,
  thread_root_id: null,
  in_thread_only: false,
  excerpt,
  created_at: new Date().toISOString(),
  user: { id: 2, name: "Grace" },
});

const groups = [
  {
    id: 3,
    name: "general",
    kind: "public_channel",
    starred: true,
    unread_count: 2,
    more_count: 0,
    messages: [message(31, "Hello general"), message(32, "Second")],
  },
  {
    id: 4,
    name: "busy",
    kind: "private_channel",
    starred: false,
    unread_count: 25,
    more_count: 5,
    messages: [message(41, "Busy one")],
  },
  {
    id: 5,
    name: "Grace",
    kind: "direct_message",
    starred: false,
    unread_count: 1,
    more_count: 0,
    messages: [message(51, "Hi Ada")],
  },
];

const settle = () =>
  act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

describe("CatchUpPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const page = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/organizations/7/catch-up"]}>
          <CatchUpPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await act(async () => root.render(page()));
    await settle();
    return async () => {
      await act(async () => root.render(page()));
      await settle();
    };
  };

  const card = () => container.querySelector("[data-catch-up-card]");
  const cardId = () => card()?.getAttribute("data-catch-up-card");
  const button = (text: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === text
    ) as HTMLButtonElement;
  const click = async (text: string) => {
    await act(async () => button(text).click());
    await settle();
  };
  const press = async (key: string, target: EventTarget = document.body) => {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
    await settle();
  };
  const pointer = (type: string, clientX: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX, clientY: 0 });
    Object.defineProperty(event, "pointerType", { value: "touch" });
    Object.defineProperty(event, "pointerId", { value: 1 });
    card()?.dispatchEvent(event);
  };
  const swipe = async (dx: number) => {
    await act(async () => {
      pointer("pointerdown", 100);
      pointer("pointermove", 100 + dx / 2);
      pointer("pointermove", 100 + dx);
      pointer("pointerup", 100 + dx);
    });
    await settle();
  };

  beforeEach(() => {
    mockUnreadCounts = {};
    mockMarkAsRead.mockClear();
    mockReleaseUnreadHold.mockClear();
    mockApplyUnreadCounts.mockClear();
    list.mockReset();
    markReadUpTo.mockReset();
    markReadUpTo.mockResolvedValue(undefined);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows one card at a time with its unread messages and progress", async () => {
    list.mockResolvedValue({ groups });
    await render();

    expect(container.querySelectorAll("[data-catch-up-card]")).toHaveLength(1);
    expect(cardId()).toBe("3");
    expect(card()?.querySelector("h3")?.textContent).toBe("#general");
    expect(card()?.textContent).toContain("Hello general");
    expect(card()?.textContent).toContain("Second");
    expect(
      Array.from(card()!.querySelectorAll("li a")).map((a) => a.getAttribute("href"))
    ).toEqual([
      "/organizations/7/channels/3?message=31",
      "/organizations/7/channels/3?message=32",
    ]);
    expect(container.querySelector("[data-catch-up-progress]")?.textContent).toBe(
      "1 of 3"
    );
  });

  it("Mark as read marks up to the newest message shown and moves on", async () => {
    list.mockResolvedValue({ groups });
    await render();

    await click("Mark as read");

    expect(mockReleaseUnreadHold).toHaveBeenCalledWith(3);
    expect(markReadUpTo).toHaveBeenCalledWith(3, 32);
    expect(mockMarkAsRead).not.toHaveBeenCalled();
    expect(cardId()).toBe("4");
    expect(container.querySelector("[data-catch-up-progress]")?.textContent).toBe(
      "2 of 3"
    );
  });

  it("marks a card past the cap read as a whole", async () => {
    list.mockResolvedValue({ groups: [groups[1]] });
    await render();

    expect(card()?.textContent).toContain("Open #busy for 5 more");
    await click("Mark as read");

    expect(markReadUpTo).not.toHaveBeenCalled();
    expect(mockMarkAsRead).toHaveBeenCalledWith(4);
  });

  it("falls back to marking the whole channel read when the request fails", async () => {
    markReadUpTo.mockRejectedValue(new Error("gone"));
    list.mockResolvedValue({ groups: [groups[2]] });
    await render();

    await click("Mark as read");

    expect(mockMarkAsRead).toHaveBeenCalledWith(5);
  });

  it("Keep unread moves on without marking anything", async () => {
    list.mockResolvedValue({ groups });
    await render();

    await click("Keep unread");

    expect(cardId()).toBe("4");
    expect(markReadUpTo).not.toHaveBeenCalled();
    expect(mockMarkAsRead).not.toHaveBeenCalled();
  });

  it("ends with You're all caught up and a tally", async () => {
    list.mockResolvedValue({ groups });
    await render();

    await click("Mark as read");
    await click("Keep unread");
    await click("Mark as read");

    expect(card()).toBeNull();
    expect(container.textContent).toContain(CAUGHT_UP);
    expect(container.textContent).toContain("2 marked as read, 1 kept unread");
  });

  it("is caught up straight away with nothing unread", async () => {
    list.mockResolvedValue({ groups: [] });
    await render();

    expect(container.textContent).toContain(CAUGHT_UP);
  });

  it("→ marks read and ← keeps unread, but not while typing", async () => {
    list.mockResolvedValue({ groups });
    await render();

    await press("ArrowRight");
    expect(markReadUpTo).toHaveBeenCalledWith(3, 32);
    expect(cardId()).toBe("4");

    await press("ArrowLeft");
    expect(cardId()).toBe("5");
    expect(mockMarkAsRead).not.toHaveBeenCalled();

    const input = document.createElement("input");
    container.appendChild(input);
    await press("ArrowRight", input);
    expect(cardId()).toBe("5");
  });

  it("a swipe right marks read, left keeps unread, a short one does nothing", async () => {
    list.mockResolvedValue({ groups });
    await render();

    await swipe(SWIPE_THRESHOLD / 2);
    expect(cardId()).toBe("3");
    expect(markReadUpTo).not.toHaveBeenCalled();

    await swipe(SWIPE_THRESHOLD + 20);
    expect(markReadUpTo).toHaveBeenCalledWith(3, 32);
    expect(cardId()).toBe("4");

    await swipe(-(SWIPE_THRESHOLD + 20));
    expect(cardId()).toBe("5");
    expect(mockMarkAsRead).not.toHaveBeenCalled();
  });

  it("skips a channel read elsewhere meanwhile", async () => {
    list.mockResolvedValue({ groups });
    const rerender = await render();

    mockUnreadCounts = { 3: 2, 4: 0, 5: 1 };
    await rerender();
    await click("Keep unread");

    expect(cardId()).toBe("5");
  });

  it("takes the list once, not again while on it", async () => {
    list.mockResolvedValue({ groups });
    const rerender = await render();
    await click("Mark as read");
    mockUnreadCounts = { 4: 25, 5: 1 };
    await rerender();

    expect(list).toHaveBeenCalledTimes(1);
    expect(cardId()).toBe("4");
  });
});
