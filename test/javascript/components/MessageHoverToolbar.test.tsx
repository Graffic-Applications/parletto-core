/**
 * The desktop hover bar on a message keeps the quick reactions,
 * Add reaction and Reply in thread, and puts everything else behind a
 * "More actions" menu. Every button in the bar shows a tooltip on hover
 * (after a short delay) and on keyboard focus.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { TOOLTIP_DELAY } from "../../../app/javascript/react/components/ui/Tooltip";
import type { Message } from "../../../app/javascript/react/types";
import { openMoreMenu } from "../support/messageMoreMenu";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me", notification_keywords: [] } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = (overrides: Partial<Message> = {}) =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-11-13T10:00:00Z",
    updated_at: "2026-11-13T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as Message;

describe("message hover bar", () => {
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

  const toolbar = () => container.querySelector("[role='toolbar']")!;
  const barLabels = () =>
    Array.from(toolbar().querySelectorAll("button")).map((b) => b.getAttribute("aria-label"));
  const menu = (label: string) =>
    document.querySelector<HTMLElement>(`[role='menu'][aria-label='${label}']`);
  const menuLabels = (label = "More actions") =>
    Array.from(menu(label)?.querySelectorAll("[role='menuitem']") ?? []).map((i) => i.textContent);
  const menuItem = (text: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("[role='menuitem']")).find(
      (i) => i.textContent === text
    )!;
  const barButton = (label: string) =>
    toolbar().querySelector<HTMLButtonElement>(`button[aria-label='${label}']`)!;
  const tooltip = () => document.querySelector("[role='tooltip']");

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  describe("the bar", () => {
    it("shows only the quick reactions, Add reaction, Reply in thread and More", () => {
      render(
        <MessageContextMenu
          message={message({ user_id: 1, edited: true } as Partial<Message>)}
          currentUserId={1}
          onMarkUnread={jest.fn()}
          onEdit={jest.fn()}
        />
      );

      expect(barLabels()).toEqual([
        "React with 👍",
        "React with ❤️",
        "React with 😂",
        "Add reaction",
        "Reply in thread",
        "More actions",
      ]);
    });

    it("has no Reply in thread in the thread panel", () => {
      render(
        <MessageContextMenu message={message({ id: 15, thread_root_id: 12 })} currentUserId={1} inThreadPanel />
      );

      expect(barLabels()).toEqual([
        "React with 👍",
        "React with ❤️",
        "React with 😂",
        "Add reaction",
        "More actions",
      ]);
    });

    it("names a quick reaction you've made as removing it", () => {
      render(
        <MessageContextMenu
          message={message({ reactions: [{ emoji: "👍", count: 1, users: [{ id: 1, name: "Me" }] }] } as Partial<Message>)}
          currentUserId={1}
        />
      );

      expect(barButton("Remove 👍 reaction").getAttribute("aria-pressed")).toBe("true");
    });
  });

  describe("the More menu", () => {
    it("holds the rest of the actions for your own edited message", async () => {
      render(
        <MessageContextMenu
          message={message({ user_id: 1, edited: true } as Partial<Message>)}
          currentUserId={1}
          onMarkUnread={jest.fn()}
        />
      );
      expect(menu("More actions")).toBeNull();
      expect(barButton("More actions").getAttribute("aria-expanded")).toBe("false");

      await openMoreMenu();

      expect(barButton("More actions").getAttribute("aria-expanded")).toBe("true");
      expect(menuLabels()).toEqual([
        "Thread notifications",
        "Unfollow thread",
        "Copy link",
        "Copy text",
        "Forward",
        "Mark unread",
        "Edit message",
        "View edit history",
        "Delete message",
      ]);
      // Rendered into <body>, out of the transformed channel column
      expect(container.contains(menu("More actions"))).toBe(false);
    });

    it("offers no Edit or Delete on someone else's message", async () => {
      render(<MessageContextMenu message={message()} currentUserId={1} />);

      await openMoreMenu();

      expect(menuLabels()).toEqual([
        "Thread notifications",
        "Follow thread",
        "Copy link",
        "Copy text",
        "Forward",
      ]);
    });

    it("offers no Edit on your own poll", async () => {
      render(
        <MessageContextMenu
          message={message({ user_id: 1, poll: { id: 1 } } as unknown as Partial<Message>)}
          currentUserId={1}
        />
      );

      await openMoreMenu();

      expect(menuLabels()).not.toContain("Edit message");
      expect(menuLabels()).toContain("Delete message");
    });

    it("edits the message and closes", async () => {
      const onEdit = jest.fn();
      render(<MessageContextMenu message={message({ user_id: 1 })} currentUserId={1} onEdit={onEdit} />);

      await openMoreMenu();
      await act(async () => menuItem("Edit message").click());

      expect(onEdit).toHaveBeenCalledWith(12);
      expect(menu("More actions")).toBeNull();
    });

    it("asks before deleting", async () => {
      render(<MessageContextMenu message={message({ user_id: 1 })} currentUserId={1} onDelete={jest.fn()} />);

      await openMoreMenu();
      await act(async () => menuItem("Delete message").click());

      expect(document.querySelector("[role='dialog']")?.textContent).toMatch(/delete/i);
    });

    it("closes on Escape and puts focus back on the More button", async () => {
      render(<MessageContextMenu message={message()} currentUserId={1} />);

      await openMoreMenu();
      expect(document.activeElement).toBe(menuItem("Thread notifications"));
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });

      expect(menu("More actions")).toBeNull();
      expect(document.activeElement).toBe(barButton("More actions"));
    });

    it("keeps the bar showing while the menu is open", async () => {
      render(<MessageContextMenu message={message()} currentUserId={1} />);
      const bar = toolbar().parentElement!;
      expect(bar.className).toContain("opacity-0");

      await openMoreMenu();

      expect(bar.className).toContain("opacity-100");
      expect(bar.className).not.toMatch(/(^|\s)opacity-0/);
    });
  });

  describe("tooltips", () => {
    const hover = (element: Element) =>
      act(() => {
        element.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body }));
      });
    const unhover = (element: Element) =>
      act(() => {
        element.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
      });

    it("shows what a button does after a short hover, and hides when the pointer leaves", () => {
      jest.useFakeTimers();
      render(<MessageContextMenu message={message()} currentUserId={1} />);

      hover(barButton("Reply in thread"));
      act(() => jest.advanceTimersByTime(TOOLTIP_DELAY - 50));
      expect(tooltip()).toBeNull();
      act(() => jest.advanceTimersByTime(50));
      expect(tooltip()?.textContent).toBe("Reply in thread");
      // In <body>, so the channel column's transform can't misplace it
      expect(container.contains(tooltip())).toBe(false);

      unhover(barButton("Reply in thread"));
      expect(tooltip()).toBeNull();
    });

    it("has a tooltip on every button in the bar", () => {
      jest.useFakeTimers();
      render(<MessageContextMenu message={message()} currentUserId={1} />);

      for (const label of barLabels()) {
        hover(barButton(label!));
        act(() => jest.advanceTimersByTime(TOOLTIP_DELAY));
        expect(tooltip()?.textContent).toBe(label);
        unhover(barButton(label!));
      }
    });

    it("never shows for a pointer that only passes over", () => {
      jest.useFakeTimers();
      render(<MessageContextMenu message={message()} currentUserId={1} />);

      hover(barButton("Add reaction"));
      act(() => jest.advanceTimersByTime(100));
      unhover(barButton("Add reaction"));
      act(() => jest.advanceTimersByTime(TOOLTIP_DELAY));

      expect(tooltip()).toBeNull();
    });

    it("shows right away on keyboard focus and hides on Escape", () => {
      render(<MessageContextMenu message={message()} currentUserId={1} />);

      act(() => barButton("More actions").focus());
      expect(tooltip()?.textContent).toBe("More actions");

      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(tooltip()).toBeNull();
    });
  });
});
