/**
 * "Block user": a blocked person's message shows as one collapsed line,
 * "Message from a blocked user", until the viewer clicks it. Everyone else's
 * messages, and a blocked person's deleted one, show as before.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/contexts/BlockedUsersContext", () => ({
  useBlockedUsers: () => ({ isBlocked: (id: number | null | undefined) => id === 2 }),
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

const from = (userId: number, name: string, extra: Partial<MessageType> = {}): MessageType => ({
  id: 10 + userId,
  content: `<div>Hello from ${name}</div>`,
  user_id: userId,
  channel_id: 3,
  created_at: "2026-12-13T10:00:00Z",
  updated_at: "2026-12-13T10:00:00Z",
  user: {
    id: userId,
    name,
    email: `${name.toLowerCase()}@example.com`,
    created_at: "2026-12-13T10:00:00Z",
    updated_at: "2026-12-13T10:00:00Z",
  },
  ...extra,
});

describe("a blocked person's message", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("is collapsed, without the author's name or text, until clicked", () => {
    render(<Message message={from(2, "Pat")} />);

    expect(container.textContent).toContain("Message from a blocked user");
    expect(container.textContent).not.toContain("Pat");
    expect(container.textContent).not.toContain("Hello from Pat");
    expect(container.querySelector("[data-blocked-message]")).not.toBeNull();

    const button = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Message from a blocked user"
    )!;
    act(() => button.click());

    expect(container.textContent).toContain("Hello from Pat");
    expect(container.querySelector("[data-blocked-message]")).toBeNull();
  });

  it("leaves other people's messages as they are", () => {
    render(<Message message={from(1, "Ana")} />);

    expect(container.textContent).toContain("Hello from Ana");
    expect(container.textContent).not.toContain("blocked user");
  });

  it("shows a deleted one as deleted", () => {
    render(<Message message={from(2, "Pat", { content: "", deleted: true })} />);

    expect(container.textContent).toContain("This message was deleted");
    expect(container.textContent).not.toContain("blocked user");
  });
});
