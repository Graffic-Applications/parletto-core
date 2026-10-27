/**
 * PCORE-178: on a phone, choosing a quick reaction in the "Message options"
 * sheet toggles the reaction and then closes the sheet, so the reaction pill
 * is visible on the message.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    addReaction: jest.fn(() => Promise.resolve()),
    removeReaction: jest.fn(() => Promise.resolve()),
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const addReaction = messagesService.addReaction as jest.Mock;
const removeReaction = messagesService.removeReaction as jest.Mock;

const message = (overrides: Partial<Message> = {}) =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as Message;

describe("MessageBottomSheet quick reactions", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (msg: Message, onClose: jest.Mock, onReactionUpdate = jest.fn()) => {
    act(() => {
      root.render(
        <MemoryRouter>
          <MessageBottomSheet
            message={msg}
            currentUserId={1}
            isOpen
            onClose={onClose}
            onReactionUpdate={onReactionUpdate}
          />
        </MemoryRouter>
      );
    });
  };

  const button = (label: string) =>
    document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

  beforeEach(() => {
    jest.useFakeTimers();
    addReaction.mockClear();
    removeReaction.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  it("adds the reaction and then closes the sheet", async () => {
    const onClose = jest.fn();
    const onReactionUpdate = jest.fn();
    render(message(), onClose, onReactionUpdate);

    await act(async () => {
      button("React with 👍").click();
    });
    expect(addReaction).toHaveBeenCalledWith(3, 12, "👍");
    expect(onReactionUpdate).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes the sheet after removing an existing reaction too", async () => {
    const onClose = jest.fn();
    render(
      message({
        reactions: [{ emoji: "❤️", count: 1, users: [{ id: 1, name: "Ada" }] }],
      } as unknown as Partial<Message>),
      onClose
    );

    await act(async () => {
      button("React with ❤️").click();
    });
    expect(removeReaction).toHaveBeenCalledWith(3, 12, "❤️");
    expect(addReaction).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
