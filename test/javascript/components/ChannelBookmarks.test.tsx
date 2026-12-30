/**
 * The bookmarks bar under the channel header, its add/edit dialog,
 * and the channel details' "Add bookmark".
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChannelBookmarksBar } from "../../../app/javascript/react/components/layout/ChannelBookmarksBar";
import { ChannelBookmarkDialog } from "../../../app/javascript/react/components/dialogs/ChannelBookmarkDialog";
import { ChannelDetailsDialog } from "../../../app/javascript/react/components/dialogs/ChannelDetailsDialog";
import { channelBookmarksService } from "../../../app/javascript/react/lib/services/channelBookmarks";
import {
  isSafeBookmarkUrl,
  normalizeBookmarkUrl,
} from "../../../app/javascript/react/lib/utils/bookmarkUrl";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { Channel, ChannelBookmark } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/channelBookmarks", () => ({
  channelBookmarksService: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    move: jest.fn(),
    remove: jest.fn(),
  },
}));

// Keeps the latest subscriber so a test can deliver a bookmark_update
let mockNotify: ((data: NotificationData) => void) | undefined;
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    mockNotify = handler;
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = channelBookmarksService.list as jest.Mock;
const create = channelBookmarksService.create as jest.Mock;
const update = channelBookmarksService.update as jest.Mock;
const remove = channelBookmarksService.remove as jest.Mock;
const move = channelBookmarksService.move as jest.Mock;

const bookmark = (id: number, overrides: Partial<ChannelBookmark> = {}): ChannelBookmark => ({
  id,
  channel_id: 3,
  title: `Link ${id}`,
  url: `https://example.com/${id}`,
  position: id,
  created_at: "2026-10-29T10:00:00Z",
  created_by: { id: 1, name: "Ada" },
  ...overrides,
});

const channel = (overrides: Partial<Channel> = {}): Channel => ({
  id: 3,
  name: "release-planning",
  kind: "public_channel",
  organization_id: 7,
  archived: false,
  deleted: false,
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
  ...overrides,
});

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const button = (label: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label
  );

const typeInto = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const pressKey = (key: string) =>
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });

describe("bookmark URLs", () => {
  it("only http and https URLs with a host are safe", () => {
    expect(isSafeBookmarkUrl("https://example.com/doc")).toBe(true);
    expect(isSafeBookmarkUrl("HTTP://example.com")).toBe(true);
    for (const url of ["javascript:alert(1)", "data:text/html,hi", "ftp://example.com", "/doc", "https://"]) {
      expect(isSafeBookmarkUrl(url)).toBe(false);
    }
  });

  it("adds https:// to a bare address and refuses other schemes", () => {
    expect(normalizeBookmarkUrl(" example.com/doc ")).toBe("https://example.com/doc");
    expect(normalizeBookmarkUrl("localhost:3000/x")).toBe("https://localhost:3000/x");
    expect(normalizeBookmarkUrl("http://example.com")).toBe("http://example.com");
    expect(normalizeBookmarkUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeBookmarkUrl("data:text/html,hi")).toBeNull();
    expect(normalizeBookmarkUrl("  ")).toBeNull();
  });
});

describe("channel bookmarks", () => {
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
    queryClient = queryClient ?? new QueryClient();
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>{element}</MemoryRouter>
        </QueryClientProvider>
      );
    });
    await settle();
  };

  const bar = () => container.querySelector('[data-testid="channel-bookmarks-bar"]');
  const links = () => Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a"));

  beforeEach(() => {
    queryClient = new QueryClient();
    list.mockReset().mockResolvedValue({ success: true, bookmarks: [] });
    create.mockReset();
    update.mockReset();
    remove.mockReset().mockResolvedValue({ success: true });
    move.mockReset().mockResolvedValue({ success: true });
    (toast.success as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
    mockNotify = undefined;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("with no bookmarks shows only Add bookmark, and only to those who may add", async () => {
    const onAdd = jest.fn();
    await render(<ChannelBookmarksBar channelId={3} onAdd={onAdd} onEdit={jest.fn()} />);

    expect(list).toHaveBeenCalledWith(3);
    expect(links()).toHaveLength(0);
    expect(button("Add bookmark")?.textContent).toBe("Add bookmark");
    act(() => button("Add bookmark")!.click());
    expect(onAdd).toHaveBeenCalledTimes(1);

    await render(<ChannelBookmarksBar channelId={3} readOnly onAdd={jest.fn()} onEdit={jest.fn()} />);
    expect(bar()).toBeNull();
    await render(<ChannelBookmarksBar channelId={3} />);
    expect(bar()).toBeNull();
  });

  it("shows each bookmark as a link that opens in a new tab, title as text", async () => {
    list.mockResolvedValue({
      success: true,
      bookmarks: [bookmark(1, { title: "<b>Runbook</b>" }), bookmark(2, { title: "Board" })],
    });

    await render(<ChannelBookmarksBar channelId={3} onAdd={jest.fn()} onEdit={jest.fn()} />);

    expect(bar()?.getAttribute("aria-label")).toBe("Channel bookmarks");
    expect(links().map((a) => a.textContent)).toEqual(["<b>Runbook</b>", "Board"]);
    expect(container.querySelector("nav b")).toBeNull();
    expect(links()[0].getAttribute("href")).toBe("https://example.com/1");
    expect(links()[0].getAttribute("target")).toBe("_blank");
    expect(links()[0].getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("never renders a javascript: or data: URL as a link", async () => {
    list.mockResolvedValue({
      success: true,
      bookmarks: [
        bookmark(1, { title: "Evil", url: "javascript:alert(1)" }),
        bookmark(2, { title: "Data", url: "data:text/html,hi" }),
      ],
    });

    await render(<ChannelBookmarksBar channelId={3} onAdd={jest.fn()} onEdit={jest.fn()} />);

    expect(bar()?.textContent).toContain("Evil");
    expect(links()).toHaveLength(0);
    expect(container.innerHTML).not.toContain("javascript:");
  });

  it("edits and removes from a bookmark's menu, which the keyboard can drive", async () => {
    list.mockResolvedValue({ success: true, bookmarks: [bookmark(1), bookmark(2)] });
    const onEdit = jest.fn();
    await render(<ChannelBookmarksBar channelId={3} onAdd={jest.fn()} onEdit={onEdit} />);

    const options = button("Options for bookmark Link 2")!;
    act(() => options.click());
    expect(options.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement?.textContent?.trim()).toBe("Edit bookmark");
    pressKey("ArrowDown");
    expect(document.activeElement?.textContent?.trim()).toBe("Move left");
    pressKey("ArrowDown");
    expect(document.activeElement?.textContent?.trim()).toBe("Remove bookmark");
    pressKey("Escape");
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(options);

    act(() => options.click());
    act(() => button("Edit bookmark")!.click());
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }));

    list.mockResolvedValue({ success: true, bookmarks: [bookmark(1)] });
    act(() => button("Options for bookmark Link 2")!.click());
    act(() => button("Remove bookmark")!.click());
    await settle();

    expect(remove).toHaveBeenCalledWith(3, 2);
    expect(toast.success).toHaveBeenCalledWith("Bookmark removed");
    expect(links().map((a) => a.textContent)).toEqual(["Link 1"]);
  });

  it("moves a bookmark left or right, offering only the ways it can go", async () => {
    list.mockResolvedValue({ success: true, bookmarks: [bookmark(1), bookmark(2), bookmark(3)] });
    await render(<ChannelBookmarksBar channelId={3} onAdd={jest.fn()} onEdit={jest.fn()} />);

    const items = () =>
      Array.from(document.querySelectorAll('[role="menuitem"]')).map((item) => item.textContent?.trim());
    act(() => button("Options for bookmark Link 1")!.click());
    expect(items()).toEqual(["Edit bookmark", "Move right", "Remove bookmark"]);
    act(() => button("Options for bookmark Link 1")!.click());
    act(() => button("Options for bookmark Link 3")!.click());
    expect(items()).toEqual(["Edit bookmark", "Move left", "Remove bookmark"]);

    list.mockResolvedValue({ success: true, bookmarks: [bookmark(1), bookmark(3), bookmark(2)] });
    act(() => button("Move left")!.click());
    await settle();
    expect(move).toHaveBeenCalledWith(3, 3, 1);
    expect(links().map((a) => a.textContent)).toEqual(["Link 1", "Link 3", "Link 2"]);
    expect(document.activeElement).toBe(button("Options for bookmark Link 3"));

    act(() => button("Options for bookmark Link 3")!.click());
    act(() => button("Move right")!.click());
    await settle();
    expect(move).toHaveBeenLastCalledWith(3, 3, 2);
  });

  describe("in a narrow window", () => {
    // The nav is 300px wide, each pill 100, Add 30 and "+N" 40
    let restore: (() => void)[] = [];
    const stub = (prop: "offsetWidth" | "clientWidth", get: (el: HTMLElement) => number) => {
      // clientWidth is Element's, so HTMLElement's own is only this stub
      const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop);
      Object.defineProperty(HTMLElement.prototype, prop, {
        configurable: true,
        get(this: HTMLElement) {
          return get(this);
        },
      });
      restore.push(() =>
        original
          ? Object.defineProperty(HTMLElement.prototype, prop, original)
          : delete (HTMLElement.prototype as unknown as Record<string, unknown>)[prop]
      );
    };

    beforeEach(() => {
      stub("clientWidth", (el) => (el.tagName === "NAV" ? 300 : 0));
      stub("offsetWidth", (el) =>
        el.getAttribute("aria-label") === "Add bookmark"
          ? 30
          : el.parentElement?.getAttribute("aria-hidden") === "true"
            ? 100
            : 40
      );
    });

    afterEach(() => {
      restore.forEach((fn) => fn());
      restore = [];
    });

    it("collapses the bookmarks that don't fit into a +N menu", async () => {
      list.mockResolvedValue({ success: true, bookmarks: [1, 2, 3, 4, 5].map((id) => bookmark(id)) });
      await render(<ChannelBookmarksBar channelId={3} onAdd={jest.fn()} onEdit={jest.fn()} />);

      expect(links().map((a) => a.textContent)).toEqual(["Link 1", "Link 2"]);
      const more = button("3 more bookmarks")!;
      expect(more.textContent).toBe("+3");
      act(() => more.click());
      const menuLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('[role="menu"] a'));
      expect(menuLinks.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("target")])).toEqual([
        ["Link 3", "https://example.com/3", "_blank"],
        ["Link 4", "https://example.com/4", "_blank"],
        ["Link 5", "https://example.com/5", "_blank"],
      ]);
      expect(document.activeElement).toBe(menuLinks[0]);
      pressKey("ArrowDown");
      expect(document.activeElement).toBe(menuLinks[1]);
    });

    it("shows them all when they fit", async () => {
      list.mockResolvedValue({ success: true, bookmarks: [bookmark(1), bookmark(2)] });
      await render(<ChannelBookmarksBar channelId={3} onAdd={jest.fn()} onEdit={jest.fn()} />);

      expect(links().map((a) => a.textContent)).toEqual(["Link 1", "Link 2"]);
      expect(button("1 more bookmark")).toBeUndefined();
    });
  });

  it("refreshes when a member changes this channel's bookmarks", async () => {
    await render(<ChannelBookmarksBar channelId={3} onEdit={jest.fn()} />);
    expect(bar()).toBeNull();

    list.mockResolvedValue({ success: true, bookmarks: [bookmark(1)] });
    act(() => mockNotify?.({ type: "bookmark_update", channel_id: 4 }));
    await settle();
    expect(bar()).toBeNull();

    act(() => mockNotify?.({ type: "bookmark_update", channel_id: 3 }));
    await settle();
    expect(links().map((a) => a.textContent)).toEqual(["Link 1"]);
  });

  it("is read-only in an archived channel", async () => {
    list.mockResolvedValue({ success: true, bookmarks: [bookmark(1)] });

    await render(<ChannelBookmarksBar channelId={3} readOnly onAdd={jest.fn()} onEdit={jest.fn()} />);

    expect(links()).toHaveLength(1);
    expect(button("Options for bookmark Link 1")).toBeUndefined();
    expect(button("Add bookmark")).toBeUndefined();
  });

  it("adds a bookmark, adding https:// and using the host when the name is empty", async () => {
    const onSaved = jest.fn();
    create.mockResolvedValue({ success: true, bookmark: bookmark(9) });
    await render(
      <ChannelBookmarkDialog isOpen onClose={jest.fn()} channelId={3} onSaved={onSaved} />
    );

    typeInto(document.querySelector<HTMLInputElement>("#bookmark-url")!, "www.example.com/runbook");
    act(() => button("Add")!.click());
    await settle();

    expect(create).toHaveBeenCalledWith(3, { url: "https://www.example.com/runbook", title: "example.com" });
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }));
  });

  it("refuses a javascript: link without calling the server", async () => {
    await render(<ChannelBookmarkDialog isOpen onClose={jest.fn()} channelId={3} onSaved={jest.fn()} />);

    typeInto(document.querySelector<HTMLInputElement>("#bookmark-url")!, "javascript:alert(1)");
    typeInto(document.querySelector<HTMLInputElement>("#bookmark-title")!, "Click me");
    act(() => button("Add")!.click());
    await settle();

    expect(create).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(
      "Enter a link that starts with http:// or https://"
    );
  });

  it("edits an existing bookmark", async () => {
    update.mockResolvedValue({ success: true, bookmark: bookmark(2, { title: "Grafana" }) });
    await render(
      <ChannelBookmarkDialog isOpen onClose={jest.fn()} channelId={3} bookmark={bookmark(2)} onSaved={jest.fn()} />
    );

    const title = document.querySelector<HTMLInputElement>("#bookmark-title")!;
    expect(title.value).toBe("Link 2");
    typeInto(title, "Grafana");
    act(() => button("Save")!.click());
    await settle();

    expect(update).toHaveBeenCalledWith(3, 2, { url: "https://example.com/2", title: "Grafana" });
  });

  it("lists the bookmarks in the channel details, to open, edit and remove", async () => {
    list.mockResolvedValue({ success: true, bookmarks: [bookmark(1, { title: "Runbook" }), bookmark(2)] });
    const onEditBookmark = jest.fn();
    const onClose = jest.fn();
    const details = (props: { onAddBookmark?: () => void; onEditBookmark?: (b: ChannelBookmark) => void }) => (
      <ChannelDetailsDialog channel={channel()} tab="about" onTabChange={jest.fn()} onClose={onClose} {...props} />
    );
    await render(details({ onAddBookmark: jest.fn(), onEditBookmark }));

    const section = document.querySelector<HTMLElement>('ul[aria-label="Bookmarks"]')!;
    const rows = Array.from(section.querySelectorAll("a"));
    expect(rows.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("target")])).toEqual([
      ["Runbookexample.com", "https://example.com/1", "_blank"],
      ["Link 2example.com", "https://example.com/2", "_blank"],
    ]);

    act(() => button("Edit Runbook")!.click());
    expect(onClose).toHaveBeenCalled();
    expect(onEditBookmark).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));

    act(() => button("Move Runbook down")!.click());
    await settle();
    expect(move).toHaveBeenCalledWith(3, 1, 1);
    expect(button("Move Runbook up")).toBeUndefined();

    list.mockResolvedValue({ success: true, bookmarks: [bookmark(2)] });
    act(() => button("Remove Runbook")!.click());
    await settle();
    expect(remove).toHaveBeenCalledWith(3, 1);
    expect(document.querySelectorAll('ul[aria-label="Bookmarks"] li')).toHaveLength(1);

    // Read-only: the links, without Edit or Remove
    await render(details({}));
    expect(document.querySelectorAll('ul[aria-label="Bookmarks"] a')).toHaveLength(1);
    expect(button("Edit Link 2")).toBeUndefined();
    expect(button("Remove Link 2")).toBeUndefined();
  });

  it("offers Add bookmark in the channel details when it is allowed", async () => {
    const onAddBookmark = jest.fn();
    const details = (props: { onAddBookmark?: () => void }) => (
      <ChannelDetailsDialog
        channel={channel()}
        tab="about"
        onTabChange={jest.fn()}
        onClose={jest.fn()}
        {...props}
      />
    );
    await render(details({ onAddBookmark }));

    act(() => button("Add bookmark")!.click());
    expect(onAddBookmark).toHaveBeenCalledTimes(1);

    // The page leaves it out for an archived channel
    await render(details({}));
    expect(button("Add bookmark")).toBeUndefined();
  });
});
