/**
 * PCORE-416: the thread bell in the hover bar (under More since PCORE-415) and the phone sheet showed
 * "off" for every channel message, since the list never had the viewer's
 * thread state, so the first click on a followed thread muted it. The
 * server now sends thread_participation_muted (null: not in the thread,
 * which it counts as muted), and a click asks for the state the bell showed.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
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
  },
}));

const toggleThreadMute = messagesService.toggleThreadMute as jest.Mock;

const message = (overrides: Partial<MessageType> = {}) =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 2,
    user: { id: 2, name: "Bea" },
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-11-12T10:00:00Z",
    updated_at: "2026-11-12T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as MessageType;

describe("Thread bell", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>{element}</MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  // The bell is an item in the hover bar's More menu (PCORE-415)
  const hoverBell = async () => {
    if (!document.querySelector("[role=menu]")) {
      await click(container.querySelector<HTMLButtonElement>("button[aria-label='More actions']")!);
    }
    return Array.from(document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")).find((b) =>
      /thread notifications/i.test(b.textContent || "")
    )!;
  };
  const hoverBellLabel = async () => (await hoverBell()).textContent;

  const sheetBell = () =>
    Array.from(document.querySelectorAll("button")).find((b) =>
      /thread notifications/i.test(b.textContent || "")
    )!;

  const click = async (button: HTMLButtonElement) => {
    await act(async () => {
      button.click();
    });
  };

  beforeEach(() => {
    toggleThreadMute.mockReset();
    toggleThreadMute.mockImplementation((_channelId, _messageId, muted?: boolean) =>
      Promise.resolve({ success: true, muted: muted ?? false })
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  describe("in the hover bar", () => {
    it("shows a followed thread as on, and one click mutes it", async () => {
      render(<Message message={message({ thread_participation_muted: false })} currentUserId={1} />);

      expect(await hoverBellLabel()).toBe("Turn off thread notifications");
      await click(await hoverBell());

      expect(toggleThreadMute).toHaveBeenCalledTimes(1);
      expect(toggleThreadMute).toHaveBeenCalledWith(3, 12, true);
      expect(await hoverBellLabel()).toBe("Turn on thread notifications");
    });

    it("shows a thread the viewer isn't in as off, and one click follows it", async () => {
      render(<Message message={message({ thread_participation_muted: null })} currentUserId={1} />);

      expect(await hoverBellLabel()).toBe("Turn on thread notifications");
      await click(await hoverBell());

      expect(toggleThreadMute).toHaveBeenCalledWith(3, 12, false);
      expect(await hoverBellLabel()).toBe("Turn off thread notifications");
    });

    it("shows a muted thread as off, and one click unmutes it", async () => {
      render(<Message message={message({ thread_participation_muted: true })} currentUserId={1} />);

      expect(await hoverBellLabel()).toBe("Turn on thread notifications");
      await click(await hoverBell());

      expect(toggleThreadMute).toHaveBeenCalledWith(3, 12, false);
      expect(await hoverBellLabel()).toBe("Turn off thread notifications");
    });

    it("doesn't guess an unknown state: the server toggles and its answer shows", async () => {
      toggleThreadMute.mockResolvedValue({ success: true, muted: true });
      render(<Message message={message()} currentUserId={1} />);

      expect(await hoverBellLabel()).toBe("Thread notifications");
      await click(await hoverBell());

      expect(toggleThreadMute).toHaveBeenCalledWith(3, 12, undefined);
      expect(await hoverBellLabel()).toBe("Turn on thread notifications");
    });

    it("goes back to what it showed when the request fails", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {});
      toggleThreadMute.mockRejectedValue(new Error("offline"));
      render(<Message message={message({ thread_participation_muted: false })} currentUserId={1} />);

      await click(await hoverBell());

      expect(await hoverBellLabel()).toBe("Turn off thread notifications");
    });
  });

  describe("in the phone sheet", () => {
    const renderSheet = (threadParticipationMuted: boolean | undefined) =>
      render(
        <MessageBottomSheet
          message={message()}
          currentUserId={1}
          threadParticipationMuted={threadParticipationMuted}
          isOpen
          onClose={jest.fn()}
        />
      );

    it("offers to turn off a followed thread, and one tap mutes it", async () => {
      renderSheet(false);

      expect(sheetBell().textContent).toBe("Turn off thread notifications");
      await click(sheetBell());

      expect(toggleThreadMute).toHaveBeenCalledTimes(1);
      expect(toggleThreadMute).toHaveBeenCalledWith(3, 12, true);
    });

    it("offers to turn on a thread the viewer isn't following, and one tap follows it", async () => {
      renderSheet(true);

      expect(sheetBell().textContent).toBe("Turn on thread notifications");
      await click(sheetBell());

      expect(toggleThreadMute).toHaveBeenCalledWith(3, 12, false);
    });
  });
});
