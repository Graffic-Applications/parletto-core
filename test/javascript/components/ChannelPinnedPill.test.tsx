/**
 * "N Pinned" at the start of the channel's bookmarks bar: shown only while
 * something is pinned, opens the pinned messages, and choosing one jumps
 * to it with its message link.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelPinsProvider } from "../../../app/javascript/react/contexts/ChannelPinsContext";
import { ChannelBookmarksBar } from "../../../app/javascript/react/components/layout/ChannelBookmarksBar";
import { pinsService } from "../../../app/javascript/react/lib/services/pins";
import { channelBookmarksService } from "../../../app/javascript/react/lib/services/channelBookmarks";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { ChannelBookmark, Pin } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/pins", () => ({
  pinsService: { list: jest.fn(), pin: jest.fn(), unpin: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channelBookmarks", () => ({
  channelBookmarksService: { list: jest.fn(), move: jest.fn(), remove: jest.fn() },
}));

// Every subscriber, so a test can deliver a pin_update to the pins
const mockHandlers = new Set<(data: NotificationData) => void>();
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => {
  const { useEffect } = jest.requireActual("react");
  return {
    useNotificationSubscription: (handler: (data: NotificationData) => void) => {
      useEffect(() => {
        mockHandlers.add(handler);
        return () => {
          mockHandlers.delete(handler);
        };
      });
    },
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listPins = pinsService.list as jest.Mock;
const listBookmarks = channelBookmarksService.list as jest.Mock;

const pinFor = (messageId: number, overrides: Partial<Pin> = {}): Pin => ({
  id: messageId * 10,
  message_id: messageId,
  channel_id: 3,
  thread_root_id: null,
  pinned_at: new Date().toISOString(),
  pinned_by: { id: 1, name: "Ada" },
  message: {
    id: messageId,
    excerpt: `Message ${messageId}`,
    created_at: "2026-10-22T10:00:00Z",
    user: { id: 2, name: "Bea" },
  },
  ...overrides,
});

const bookmark = (id: number): ChannelBookmark => ({
  id,
  channel_id: 3,
  title: `Link ${id}`,
  url: `https://example.com/${id}`,
  position: id,
  created_at: "2026-10-29T10:00:00Z",
  created_by: { id: 1, name: "Ada" },
});

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const Location = () => {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
};

const bar = () => document.querySelector<HTMLElement>("[data-testid='channel-bookmarks-bar']");
const pill = () => document.querySelector<HTMLButtonElement>("[data-testid='channel-pinned-pill']");
const flyout = () => document.querySelector<HTMLElement>("[data-testid='pinned-messages-flyout']");

describe("the N Pinned pill", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  const settle = async () => {
    do {
      await flush();
    } while (queryClient.isFetching() > 0);
    await flush();
  };

  const render = async (element: React.ReactElement) => {
    queryClient = new QueryClient();
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/channels/:id/*"
                element={
                  <>
                    <ChannelPinsProvider channelId={3}>{element}</ChannelPinsProvider>
                    <Location />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await settle();
  };

  beforeEach(() => {
    listPins.mockReset().mockResolvedValue({ success: true, pins: [] });
    listBookmarks.mockReset().mockResolvedValue({ success: true, bookmarks: [] });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("comes first in the bar with the count, before the bookmarks", async () => {
    listPins.mockResolvedValue({ success: true, pins: [pinFor(20), pinFor(12)] });
    listBookmarks.mockResolvedValue({ success: true, bookmarks: [bookmark(1)] });
    await render(<ChannelBookmarksBar channelId={3} onAdd={jest.fn()} onEdit={jest.fn()} />);

    expect(pill()?.textContent).toBe("2 Pinned");
    expect(pill()?.getAttribute("aria-label")).toBe("2 pinned messages");
    const items = Array.from(bar()!.querySelectorAll("button, a")).filter(
      (el) => !el.closest("[aria-hidden]")
    );
    expect(items[0]).toBe(pill());
    // Not a bookmark: no options menu of its own
    expect(
      Array.from(bar()!.querySelectorAll("button")).map((b) => b.getAttribute("aria-label"))
    ).not.toContain("Options for bookmark 2 Pinned");
  });

  it("is not shown while nothing is pinned", async () => {
    listBookmarks.mockResolvedValue({ success: true, bookmarks: [bookmark(1)] });
    await render(<ChannelBookmarksBar channelId={3} onAdd={jest.fn()} onEdit={jest.fn()} />);

    expect(bar()).not.toBeNull();
    expect(pill()).toBeNull();
  });

  it("shows the bar for pins alone, where it would otherwise be hidden", async () => {
    listPins.mockResolvedValue({ success: true, pins: [pinFor(12)] });
    await render(<ChannelBookmarksBar channelId={3} readOnly />);

    expect(bar()).not.toBeNull();
    expect(pill()?.textContent).toBe("1 Pinned");
    expect(pill()?.getAttribute("aria-label")).toBe("1 pinned message");
  });

  it("opens the list, newest pin first, and choosing one jumps to it", async () => {
    listPins.mockResolvedValue({ success: true, pins: [pinFor(20), pinFor(12)] });
    await render(<ChannelBookmarksBar channelId={3} />);

    expect(flyout()).toBeNull();
    act(() => pill()!.click());

    expect(pill()!.getAttribute("aria-expanded")).toBe("true");
    expect(flyout()!.textContent).toContain("2 pinned messages");
    const entries = flyout()!.querySelectorAll<HTMLButtonElement>("li button");
    expect(Array.from(entries).map((b) => b.textContent)).toEqual([
      expect.stringContaining("Message 20"),
      expect.stringContaining("Message 12"),
    ]);

    act(() => entries[1].click());

    expect(flyout()).toBeNull();
    expect(document.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/7/channels/3?message=12"
    );
  });

  it("closes on Escape, which goes no further, and focus returns to the pill", async () => {
    listPins.mockResolvedValue({ success: true, pins: [pinFor(12)] });
    await render(<ChannelBookmarksBar channelId={3} />);
    const outer = jest.fn();
    document.addEventListener("keydown", outer);

    act(() => pill()!.click());
    expect(document.activeElement).toBe(flyout());
    act(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });

    expect(flyout()).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(pill());
    document.removeEventListener("keydown", outer);
  });

  it("keeps the count and the open list live as members pin and unpin", async () => {
    listPins.mockResolvedValue({ success: true, pins: [pinFor(12)] });
    await render(<ChannelBookmarksBar channelId={3} />);
    act(() => pill()!.click());

    listPins.mockResolvedValue({ success: true, pins: [pinFor(20), pinFor(12)] });
    await act(async () =>
      mockHandlers.forEach((h) => h({ type: "pin_update", channel_id: 3, message_id: 20 }))
    );
    await settle();
    expect(pill()?.textContent).toBe("2 Pinned");
    expect(flyout()!.querySelectorAll("li")).toHaveLength(2);

    listPins.mockResolvedValue({ success: true, pins: [] });
    await act(async () =>
      mockHandlers.forEach((h) => h({ type: "pin_update", channel_id: 3, message_id: 20 }))
    );
    await settle();
    expect(pill()).toBeNull();
    expect(flyout()).toBeNull();
    expect(bar()).toBeNull();
  });

  it("is a phone's whole bar, its list a bottom sheet, without fetching bookmarks", async () => {
    listPins.mockResolvedValue({ success: true, pins: [pinFor(12)] });
    listBookmarks.mockResolvedValue({ success: true, bookmarks: [bookmark(1)] });
    await render(<ChannelBookmarksBar channelId={3} pinsOnly />);

    expect(listBookmarks).not.toHaveBeenCalled();
    expect(bar()!.querySelectorAll("a")).toHaveLength(0);
    expect(bar()!.textContent).not.toContain("Add bookmark");
    act(() => pill()!.click());
    expect(flyout()!.getAttribute("aria-modal")).toBe("true");
  });

  it("is hidden on a phone while nothing is pinned", async () => {
    await render(<ChannelBookmarksBar channelId={3} pinsOnly />);

    expect(bar()).toBeNull();
  });
});
