/**
 * PCORE-230: a thread reply also sent to the channel shows in the channel's
 * timeline with a "replied to a thread" line, its message link; the thread
 * panel shows it as a plain reply.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));
jest.mock("../../../app/javascript/react/contexts/SavedMessagesContext", () => ({
  useSavedMessages: () => null,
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

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = (overrides: Partial<MessageType> = {}) =>
  ({
    id: 12,
    content: "<div>Also here</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: 9,
    also_in_channel: true,
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
    user: { id: 2, name: "Bob", email: "bob@example.com" },
    reactions: [],
    ...overrides,
  }) as unknown as MessageType;

describe("ThreadBroadcastLine", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (element: React.ReactElement) =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
          <Routes>
            <Route path="/organizations/:organizationId/channels/:id" element={element} />
          </Routes>
        </MemoryRouter>
      )
    );

  const line = () =>
    container.querySelector<HTMLAnchorElement>('[data-testid="thread-broadcast-line"]');

  it("links a reply in the timeline to its thread", () => {
    render(<Message message={message()} />);

    expect(line()!.textContent).toBe("replied to a thread");
    expect(line()!.getAttribute("href")).toBe(
      "/organizations/7/channels/3/threads/9?message=12"
    );
  });

  it("has no line in the thread panel or for other messages", () => {
    render(<Message message={message()} inThreadPanel />);
    expect(line()).toBeNull();

    render(<Message message={message({ also_in_channel: false })} />);
    expect(line()).toBeNull();

    render(
      <Message
        message={message({ thread_root_id: undefined, also_in_channel: false })}
      />
    );
    expect(line()).toBeNull();
  });
});
