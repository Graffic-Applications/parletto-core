/**
 * PCORE-719: a long press on a reaction pill (or a right-click) lists who
 * reacted, while a tap still toggles it; the quick reactions are the
 * user's recent emoji, six on the phone's sheet and three on the desktop
 * bar, with the fixed three when there is no history.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { ReactionPill } from "../../../app/javascript/react/components/messages/ReactionPill";
import { ReactionUsersSheet } from "../../../app/javascript/react/components/messages/ReactionUsersSheet";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

let mockRecentEmoji: string[] | undefined;
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Me", notification_keywords: [], recent_emoji: mockRecentEmoji },
  }),
}));

const mockReactionUsers = jest.fn();
jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    reactionUsers: (...args: unknown[]) => mockReactionUsers(...args),
    addReaction: jest.fn(() => Promise.resolve({})),
    removeReaction: jest.fn(() => Promise.resolve({})),
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = {
  id: 12,
  content: "<div>Hello</div>",
  user_id: 2,
  channel_id: 3,
  thread_root_id: null,
  created_at: "2026-12-25T10:00:00Z",
  updated_at: "2026-12-25T10:00:00Z",
  reactions: [],
} as unknown as Message;

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

describe("reactions on a phone", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
            <Routes>
              <Route path="/organizations/:organizationId/channels/:id" element={element} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const sheetQuickReactions = () =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("[role='dialog'] button[aria-label^='React with ']")).map(
      (b) => b.textContent
    );
  const barQuickReactions = () =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("[role='toolbar'] button[aria-label^='React with ']")).map(
      (b) => b.textContent
    );

  beforeEach(() => {
    jest.useFakeTimers();
    mockRecentEmoji = undefined;
    mockReactionUsers.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  describe("quick reactions", () => {
    it("are the fixed three on the sheet and the bar without history", () => {
      render(<MessageBottomSheet message={message} currentUserId={1} isOpen onClose={jest.fn()} />);
      expect(sheetQuickReactions()).toEqual(["👍", "❤️", "😂"]);

      render(<MessageContextMenu message={message} currentUserId={1} />);
      expect(barQuickReactions()).toEqual(["👍", "❤️", "😂"]);
    });

    it("are the six most recent on the sheet, newest first, and three on the bar", () => {
      mockRecentEmoji = ["🎉", "🙌", "👀", "🔥", "✅", "🚀", "💯"];

      render(<MessageBottomSheet message={message} currentUserId={1} isOpen onClose={jest.fn()} />);
      expect(sheetQuickReactions()).toEqual(["🎉", "🙌", "👀", "🔥", "✅", "🚀"]);
      // The picker stays at the end of the row
      const row = document.querySelector("[role='dialog'] button[aria-label='React with 🎉']")!.parentElement!;
      expect(row.lastElementChild!.querySelector("[aria-label='More reactions']")).not.toBeNull();

      render(<MessageContextMenu message={message} currentUserId={1} />);
      expect(barQuickReactions()).toEqual(["🎉", "🙌", "👀"]);
    });

    it("skip a custom emoji this organization doesn't have", () => {
      mockRecentEmoji = [":elsewhere:", "🎉"];
      render(<MessageBottomSheet message={message} currentUserId={1} isOpen onClose={jest.fn()} />);
      expect(sheetQuickReactions()).toEqual(["🎉", "👍", "❤️", "😂"]);
    });
  });

  describe("a reaction pill", () => {
    const pill = () => container.querySelector<HTMLButtonElement>("[data-reaction-pill]")!;
    const touch = (type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent;
      const point = [{ clientX: 10, clientY: 10 }];
      Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : point });
      Object.defineProperty(event, "changedTouches", { value: point });
      act(() => {
        pill().dispatchEvent(event);
      });
    };

    const renderPill = () => {
      const onToggle = jest.fn();
      const onShowUsers = jest.fn();
      render(
        <ReactionPill
          emoji="👍"
          users={[{ id: 1, name: "Ada" }, { id: 2, name: "Bo" }]}
          reacted
          onToggle={onToggle}
          onShowUsers={onShowUsers}
        />
      );
      return { onToggle, onShowUsers };
    };

    it("keeps the names as its hover title and toggles on a tap", () => {
      const { onToggle, onShowUsers } = renderPill();
      expect(pill().title).toBe("Ada, Bo");

      act(() => pill().click());
      expect(onToggle).toHaveBeenCalledTimes(1);
      expect(onShowUsers).not.toHaveBeenCalled();
    });

    it("lists who reacted on a long press, without toggling", () => {
      (window as unknown as { ontouchstart: null }).ontouchstart = null;
      try {
        const { onToggle, onShowUsers } = renderPill();
        touch("touchstart");
        act(() => {
          jest.advanceTimersByTime(600);
        });
        expect(onShowUsers).toHaveBeenCalledTimes(1);
        touch("touchend");
        // The compatibility click after the press is swallowed
        act(() => pill().click());
        expect(onToggle).not.toHaveBeenCalled();
      } finally {
        delete (window as unknown as { ontouchstart?: null }).ontouchstart;
      }
    });

    it("lists who reacted on a right-click or a held mouse button, without toggling", () => {
      const { onToggle, onShowUsers } = renderPill();
      act(() => {
        pill().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      });
      expect(onShowUsers).toHaveBeenCalledTimes(1);

      act(() => {
        pill().dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 5, clientY: 5 }));
        jest.advanceTimersByTime(600);
        pill().dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 5, clientY: 5 }));
      });
      act(() => pill().click());
      expect(onShowUsers).toHaveBeenCalledTimes(2);
      expect(onToggle).not.toHaveBeenCalled();
    });
  });

  describe("the who-reacted sheet", () => {
    const users = [
      { id: 2, name: "Bo Member" },
      { id: 1, name: "Me" },
    ];

    it("lists the names at once, under the emoji, and fills in photos", async () => {
      let resolve!: (value: unknown) => void;
      mockReactionUsers.mockReturnValue(new Promise((r) => (resolve = r)));
      const onClose = jest.fn();
      render(
        <ReactionUsersSheet
          channelId={3}
          messageId={12}
          emoji="👍"
          users={users}
          currentUserId={1}
          onClose={onClose}
        />
      );

      const dialog = document.querySelector<HTMLElement>("[data-reaction-users]")!;
      expect(dialog.getAttribute("role")).toBe("dialog");
      const title = document.getElementById(dialog.getAttribute("aria-labelledby")!)!;
      expect(title.textContent).toContain("👍");
      expect(title.textContent).toContain("2 people");
      const rows = () => Array.from(dialog.querySelectorAll("li")).map((li) => li.textContent);
      expect(rows()).toEqual(["BBo Member", "MMe (you)"]);
      expect(mockReactionUsers).toHaveBeenCalledWith(3, 12);

      resolve({
        reactions: [
          { emoji: "👍", users: [{ id: 2, name: "Bo Member", photo_url: "/photo/bo.png" }, { id: 1, name: "Me", photo_url: null }] },
        ],
      });
      await flush();
      const photos = Array.from(dialog.querySelectorAll("li img")).map((img) => img.getAttribute("src"));
      expect(photos).toEqual(["/photo/bo.png"]);

      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(onClose).toHaveBeenCalled();
    });

    it("keeps the names when the photos can't be fetched", async () => {
      mockReactionUsers.mockReturnValue(Promise.reject(new Error("offline")));
      render(
        <ReactionUsersSheet channelId={3} messageId={12} emoji="🎉" users={users} onClose={jest.fn()} />
      );
      await flush();
      const dialog = document.querySelector<HTMLElement>("[data-reaction-users]")!;
      expect(dialog.querySelectorAll("li")).toHaveLength(2);
      expect(dialog.querySelectorAll("li img")).toHaveLength(0);
    });
  });
});
