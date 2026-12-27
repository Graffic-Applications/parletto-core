/**
 * The Drafts page's Sent tab (PCORE-816): the user's own messages across
 * the organization, newest first, each opening the message in its channel
 * or thread, with Load more for older ones.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { DraftsPage } from "../../../app/javascript/react/components/pages/DraftsPage";
import {
  SentMessage,
  sentMessagesService,
} from "../../../app/javascript/react/lib/services/sentMessages";
import { scheduledMessagesService } from "../../../app/javascript/react/lib/services/scheduledMessages";

jest.mock("../../../app/javascript/react/lib/services/sentMessages", () => ({
  sentMessagesService: { list: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/scheduledMessages", () => ({
  scheduledMessagesService: { listAll: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({ data: [], isLoading: false }),
  useDirectMessages: () => ({ data: [], isLoading: false }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = sentMessagesService.list as jest.Mock;
const listAll = scheduledMessagesService.listAll as jest.Mock;

const sent = (overrides: Partial<SentMessage>): SentMessage => ({
  id: 1,
  created_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
  thread_root_id: null,
  excerpt: "Hello",
  channel: { id: 3, name: "general", kind: "public_channel" },
  ...overrides,
});

const PAGE = [
  sent({ id: 30, excerpt: "Standup notes" }),
  sent({ id: 29, excerpt: "Lunch?", channel: { id: 5, name: "Grace", kind: "direct_message" } }),
  sent({ id: 28, thread_root_id: 90, excerpt: "In the thread" }),
];

const Location = () => {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
};

describe("Drafts page Sent tab", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    list.mockReset().mockResolvedValue({ success: true, messages: PAGE, has_more: false, next_before: null });
    listAll.mockReset().mockResolvedValue({ success: true, scheduled_messages: [] });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async (path: string) => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/*"
              element={
                <>
                  <DraftsPage />
                  <Location />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      );
    });
  };

  const tab = (name: string) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("[role='tab']")).find(
      (button) => button.textContent === name
    )!;
  const location = () => container.querySelector("[data-testid='location']")!.textContent;
  const rows = () => Array.from(container.querySelectorAll("[aria-label='Sent messages'] li"));
  const loadMore = () =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent === "Load more"
    );

  it("is the third tab, and loads only when picked", async () => {
    await render("/organizations/7/drafts");

    expect(Array.from(container.querySelectorAll("[role='tab']")).map((t) => t.textContent)).toEqual([
      "Drafts",
      "Scheduled",
      "Sent",
    ]);
    expect(list).not.toHaveBeenCalled();

    await act(async () => tab("Sent").click());

    expect(location()).toBe("/organizations/7/drafts?tab=sent");
    expect(tab("Sent").getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector("[role='tabpanel']")!.id).toBe("drafts-panel-sent");
    expect(list).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(3);
    expect(container.textContent).toContain("Messages you sent, newest first.");
  });

  it("reaches Sent with End and wraps to Drafts with ArrowRight", async () => {
    await render("/organizations/7/drafts");

    await act(async () => {
      tab("Drafts").dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    });
    expect(location()).toBe("/organizations/7/drafts?tab=sent");
    expect(document.activeElement).toBe(tab("Sent"));

    await act(async () => {
      tab("Sent").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(location()).toBe("/organizations/7/drafts");
  });

  it("lists each one with its conversation and time, and opens the message", async () => {
    await render("/organizations/7/drafts?tab=sent");

    const items = rows();
    expect(items.map((li) => li.querySelector("a")!.getAttribute("href"))).toEqual([
      "/organizations/7/channels/3?message=30",
      "/organizations/7/channels/5?message=29",
      "/organizations/7/channels/3/threads/90?message=28",
    ]);
    expect(items[0].textContent).toBe("#general·5 minutes agoStandup notes");
    expect(items[1].textContent).toBe("Grace·5 minutes agoLunch?");
    expect(items[2].textContent).toBe("#generalin thread·5 minutes agoIn the thread");
    expect(items.some((li) => li.querySelector("button"))).toBe(false);

    act(() => items[2].querySelector("a")!.click());
    expect(location()).toBe("/organizations/7/channels/3/threads/90?message=28");
  });

  it("loads older ones with Load more until the last page", async () => {
    list.mockResolvedValueOnce({ success: true, messages: PAGE, has_more: true, next_before: "28" });
    await render("/organizations/7/drafts?tab=sent");

    list.mockResolvedValueOnce({
      success: true,
      // One already listed comes again, as when a message is sent meanwhile
      messages: [PAGE[2], sent({ id: 27, excerpt: "Older" })],
      has_more: false,
      next_before: null,
    });
    await act(async () => loadMore()!.click());

    expect(list).toHaveBeenLastCalledWith("28");
    expect(rows().map((li) => li.querySelector("a")!.getAttribute("href")!.split("=")[1])).toEqual([
      "30",
      "29",
      "28",
      "27",
    ]);
    expect(loadMore()).toBeUndefined();
  });

  it("says what shows up when there are none", async () => {
    list.mockResolvedValue({ success: true, messages: [], has_more: false, next_before: null });
    await render("/organizations/7/drafts?tab=sent");

    expect(container.querySelector("[aria-label='Sent messages']")).toBeNull();
    expect(container.textContent).toContain("No sent messages.");
  });
});
