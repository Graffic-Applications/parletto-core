/**
 * Follow thread / Unfollow thread (PCORE-858): the hover bar's More menu,
 * the phone sheet and the thread panel's Follow/Following button follow a
 * thread without replying, or leave it, by the root's `following`.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { ThreadPanelHeader } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanelHeader";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    toggleThreadMute: jest.fn(),
    followThread: jest.fn(),
    unfollowThread: jest.fn(),
  },
}));

const followThread = messagesService.followThread as jest.Mock;
const unfollowThread = messagesService.unfollowThread as jest.Mock;

// Each test its own root id: what the user chose is kept per thread
let nextId = 100;
const message = (overrides: Partial<MessageType> = {}) =>
  ({
    id: nextId++,
    content: "<div>Hello</div>",
    user_id: 2,
    user: { id: 2, name: "Bea" },
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-12-29T10:00:00Z",
    updated_at: "2026-12-29T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as MessageType;

describe("Follow thread", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>{element}</MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const click = async (button: HTMLElement) => {
    await act(async () => {
      button.click();
    });
  };

  const byText = (selector: string, pattern: RegExp) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>(selector)).find((b) =>
      pattern.test(b.textContent || "")
    );

  const hoverItem = async () => {
    if (!document.querySelector("[role=menu]")) {
      await click(container.querySelector<HTMLButtonElement>("button[aria-label='More actions']")!);
    }
    return byText("[role=menuitem]", /follow thread/i);
  };

  beforeEach(() => {
    queryClient = new QueryClient();
    followThread.mockReset().mockResolvedValue({ success: true, following: true, muted: false });
    unfollowThread.mockReset().mockResolvedValue({ success: true, following: false, muted: false });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  describe("in the hover bar's More menu", () => {
    it("offers Follow thread to someone not in the thread, and follows it", async () => {
      const msg = message({ following: false });
      render(<Message message={msg} currentUserId={1} />);
      const invalidate = jest.spyOn(queryClient, "invalidateQueries");

      const item = await hoverItem();
      expect(item?.textContent).toBe("Follow thread");
      await click(item!);

      expect(followThread).toHaveBeenCalledWith(3, msg.id);
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["threads"] });
      expect((await hoverItem())?.textContent).toBe("Unfollow thread");
    });

    it("offers Unfollow thread to a participant, and unfollows it", async () => {
      const msg = message({ following: true });
      render(<Message message={msg} currentUserId={1} />);

      const item = await hoverItem();
      expect(item?.textContent).toBe("Unfollow thread");
      await click(item!);

      expect(unfollowThread).toHaveBeenCalledWith(3, msg.id);
    });

    it("counts the author of a root without following as following it", async () => {
      render(<Message message={message({ user_id: 1 })} currentUserId={1} />);
      expect((await hoverItem())?.textContent).toBe("Unfollow thread");
    });

    it("is not offered on a reply", async () => {
      render(<Message message={message({ thread_root_id: 5, following: false })} currentUserId={1} />);
      await click(container.querySelector<HTMLButtonElement>("button[aria-label='More actions']")!);
      expect(byText("[role=menuitem]", /follow thread/i)).toBeUndefined();
    });
  });

  describe("in the phone sheet", () => {
    const renderSheet = (msg: MessageType) =>
      render(<MessageBottomSheet message={msg} currentUserId={1} isOpen onClose={jest.fn()} />);

    it("shows Follow thread beside the bell for a non-participant", async () => {
      const msg = message({ following: false });
      renderSheet(msg);

      const item = byText("button", /^Follow thread$/);
      expect(item).toBeDefined();
      await click(item!);
      expect(followThread).toHaveBeenCalledWith(3, msg.id);
    });

    it("shows Unfollow thread for a participant", () => {
      renderSheet(message({ following: true }));
      expect(byText("button", /^Unfollow thread$/)).toBeDefined();
    });
  });

  describe("in the thread panel's header", () => {
    const followButton = () => container.querySelector<HTMLButtonElement>("[data-thread-follow]");

    it("toggles between Follow and Following", async () => {
      const msg = message({ following: false });
      render(<ThreadPanelHeader onClose={jest.fn()} onBack={jest.fn()} isMobile={false} root={msg} currentUserId={1} />);

      expect(followButton()?.textContent).toBe("Follow");
      await click(followButton()!);
      expect(followThread).toHaveBeenCalledWith(3, msg.id);
      expect(followButton()?.textContent).toBe("Following");

      await click(followButton()!);
      expect(unfollowThread).toHaveBeenCalledWith(3, msg.id);
      expect(followButton()?.textContent).toBe("Follow");
    });

    it("goes back when the server refuses", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      followThread.mockRejectedValue(new Error("boom"));
      render(
        <ThreadPanelHeader
          onClose={jest.fn()}
          onBack={jest.fn()}
          isMobile={false}
          root={message({ following: false })}
          currentUserId={1}
        />
      );

      await click(followButton()!);
      expect(followButton()?.textContent).toBe("Follow");
    });

    it("has no button without a root", () => {
      render(<ThreadPanelHeader onClose={jest.fn()} onBack={jest.fn()} isMobile={false} currentUserId={1} />);
      expect(followButton()).toBeNull();
    });
  });
});
