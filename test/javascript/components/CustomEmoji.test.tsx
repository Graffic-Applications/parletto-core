/**
 * PCORE-239: a message shows the organization's custom emoji inline for
 * :name:, and a reaction stored as ":name:" shows the image. After the emoji
 * is deleted both show ":name:" as text.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { CustomEmojiProvider } from "../../../app/javascript/react/contexts/CustomEmojiContext";
import { customEmojisService } from "../../../app/javascript/react/lib/services/customEmojis";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/lib/services/customEmojis", () => ({
  customEmojisService: { list: jest.fn() },
}));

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

const list = customEmojisService.list as jest.Mock;

const shipit = {
  id: 1,
  name: "shipit",
  url: "/uploads/organizations/1/icons/emoji-abc",
  created_by: { id: 1, name: "Ana" },
  created_at: "2026-10-29T10:00:00Z",
};

const message: MessageType = {
  id: 7,
  content: "<div>Deploying :shipit: and :unknown:</div>",
  user_id: 1,
  channel_id: 3,
  created_at: "2026-10-29T10:00:00Z",
  updated_at: "2026-10-29T10:00:00Z",
  reactions: [{ emoji: ":shipit:", users: [{ id: 2, name: "Bo" }] }],
  user: {
    id: 1,
    name: "Ana",
    email: "ana@example.com",
    created_at: "2026-10-29T10:00:00Z",
    updated_at: "2026-10-29T10:00:00Z",
  },
} as unknown as MessageType;

describe("custom emoji in a message", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <CustomEmojiProvider organizationId={1}>
            <Message message={message} currentUserId={2} />
          </CustomEmojiProvider>
        </QueryClientProvider>
      );
    });
    // Let the emoji query resolve
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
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
    list.mockReset();
  });

  it("shows the image for a known name, in the text and the reaction", async () => {
    list.mockResolvedValue({ success: true, custom_emojis: [shipit] });
    await render();

    const prose = container.querySelector(".prose")!;
    const img = prose.querySelector("img[data-custom-emoji='shipit']") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(shipit.url);
    expect(img.alt).toBe(":shipit:");
    expect(prose.textContent).toContain(":unknown:");

    const pill = container.querySelector("button[title='Bo']")!;
    expect(pill.querySelector("img")?.getAttribute("alt")).toBe(":shipit:");
  });

  it("shows :name: as text once the emoji is gone", async () => {
    list.mockResolvedValue({ success: true, custom_emojis: [] });
    await render();

    expect(container.querySelector("img[data-custom-emoji]")).toBeNull();
    expect(container.querySelector(".prose")!.textContent).toContain(":shipit:");
    expect(container.querySelector("button[title='Bo']")!.textContent).toContain(":shipit:");
  });
});
