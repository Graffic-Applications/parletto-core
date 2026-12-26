/**
 * The message JSON sends a deleted message with empty content.
 * The list still shows the "deleted" chip, and an organization owner still
 * reads the text through the show endpoint ("view deleted content").
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";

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

const deleted: MessageType = {
  id: 7,
  content: "",
  user_id: 1,
  channel_id: 3,
  created_at: "2026-10-22T10:00:00Z",
  updated_at: "2026-10-22T10:00:00Z",
  deleted: true,
  deleted_at: "2026-10-22T11:00:00Z",
  user: {
    id: 1,
    name: "Ana",
    email: "ana@example.com",
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
  },
};

describe("deleted message", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalFetch = global.fetch;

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
    global.fetch = originalFetch;
  });

  it("shows the deleted chip, not a button, to a member", () => {
    render(<Message message={deleted} />);

    expect(container.textContent).toContain("This message was deleted");
    expect(container.querySelector("button:not([data-author-name])")).toBeNull();
  });

  it("lets an organization owner load the deleted text from the show endpoint", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        message: {
          id: 7,
          content: "<div>the original text</div>",
          user: { name: "Ana" },
          created_at: "2026-10-22T10:00:00Z",
        },
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<Message message={deleted} isOrganizationOwner />);
    const chip = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("This message was deleted")
    ) as HTMLButtonElement;
    expect(chip).toBeDefined();

    await act(async () => {
      chip.click();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/channels/3/messages/7",
      expect.anything()
    );
    expect(document.body.textContent).toContain("the original text");
  });
});
