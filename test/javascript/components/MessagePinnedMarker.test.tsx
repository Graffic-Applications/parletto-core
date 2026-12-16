/**
 * A pinned message shows "Pinned by Ada" above it and a tint, as in Slack
 * (PCORE-640), from the channel's pins list; a deleted one shows neither.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType, Pin } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: () => null,
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => null,
}));

let mockPins: Pin[] | undefined;
jest.mock("../../../app/javascript/react/contexts/ChannelPinsContext", () => ({
  useChannelPins: () =>
    mockPins && {
      pinFor: (messageId: number) => mockPins!.find((pin) => pin.message_id === messageId),
    },
}));

const message = (extra: Partial<MessageType> = {}): MessageType =>
  ({
    id: 12,
    kind: "message",
    content: "<div>Release checklist</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-12-16T10:00:00Z",
    updated_at: "2026-12-16T10:00:00Z",
    user: { id: 2, name: "Bea" },
    reactions: [],
    ...extra,
  }) as unknown as MessageType;

const pin = { id: 1, message_id: 12, pinned_by: { id: 1, name: "Ada" } } as Pin;

describe("the pinned marker", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };
  const marker = () => container.querySelector("[data-testid='pinned-marker']");
  const article = () => container.querySelector("article")!;

  beforeEach(() => {
    mockPins = [pin];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("says who pinned a pinned message and tints it", () => {
    render(<Message message={message()} />);

    expect(marker()?.textContent).toBe("Pinned by Ada");
    expect(article().hasAttribute("data-pinned")).toBe(true);
    expect(article().className).toContain("bg-yellow-50");
  });

  it("shows on a message grouped under the previous one too", () => {
    render(<Message message={message()} isContinuation />);

    expect(marker()?.textContent).toBe("Pinned by Ada");
  });

  it("shows nothing on a message that isn't pinned, a deleted one, or outside a channel", () => {
    render(<Message message={message({ id: 13 })} />);
    expect(marker()).toBeNull();
    expect(article().hasAttribute("data-pinned")).toBe(false);

    render(<Message message={message({ deleted: true })} />);
    expect(marker()).toBeNull();

    mockPins = undefined;
    render(<Message message={message({ id: 14 })} />);
    expect(marker()).toBeNull();
  });
});
