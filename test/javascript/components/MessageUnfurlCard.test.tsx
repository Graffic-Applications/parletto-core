/**
 * PCORE-668: a message whose first link is a link to another message shows
 * the quoted message, fetched by the viewer under their own access.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { MESSAGE_UNFURL_DELETED_TEXT } from "../../../app/javascript/react/components/messages/MessageUnfurlCard";
import { useNotificationHandlers } from "../../../app/javascript/react/lib/hooks/useNotificationHandlers";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import { parseMessageUrl } from "../../../app/javascript/react/lib/utils/messageLinks";
import { ApiError } from "../../../app/javascript/react/lib/api";
import type {
  Message as MessageType,
  MessageUnfurl,
} from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockUser: { current: { id?: number; show_link_previews?: boolean } | null } = {
  current: null,
};

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser.current }),
}));

const mockOrganization: { current: { link_previews_enabled?: boolean } | null } = {
  current: null,
};

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOptionalOrganization: () =>
    mockOrganization.current ? { currentOrganization: mockOrganization.current } : undefined,
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { removeLinkPreview: jest.fn(), unfurl: jest.fn() },
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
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

const origin = window.location.origin;
const link = `${origin}/organizations/5/channels/4/threads/40?message=41`;

const message: MessageType = {
  id: 7,
  content: `<div>See <a href="${link}">${link}</a></div>`,
  user_id: 1,
  channel_id: 3,
  created_at: "2026-12-16T10:00:00Z",
  updated_at: "2026-12-16T10:00:00Z",
  user: {
    id: 1,
    name: "Ana",
    email: "ana@example.com",
    created_at: "2026-12-16T10:00:00Z",
    updated_at: "2026-12-16T10:00:00Z",
  },
  link_preview: null,
  message_unfurl_url: link,
};

const unfurl: MessageUnfurl = {
  id: 41,
  channel_id: 4,
  thread_root_id: 40,
  deleted: false,
  channel: { id: 4, name: "design", kind: "public_channel" },
  created_at: "2026-12-15T09:00:00Z",
  excerpt: "First line\nSecond line",
  file_count: 2,
  user: { id: 2, name: "Bo Builder", photo_url: null },
};

// Lets the query resolve and React render its result
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe("message unfurls", () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderMessage = async (msg: MessageType = message, organizationId = "5") => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[`/organizations/${organizationId}/channels/3`]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/channels/:channelId"
                element={<Message message={msg} currentUserId={mockUser.current?.id} />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    // Until the unfurl query has finished: one tick isn't always enough on
    // a loaded CI runner
    for (let i = 0; i < 100; i++) {
      await settle();
      if (queryClient.isFetching() === 0) break;
    }
    await settle();
  };

  const card = () => container.querySelector('[data-testid="message-unfurl"]');

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockUser.current = { id: 9, show_link_previews: true };
    mockOrganization.current = null;
    (messagesService.removeLinkPreview as jest.Mock).mockReset();
    (messagesService.unfurl as jest.Mock).mockReset();
    (messagesService.unfurl as jest.Mock).mockResolvedValue({ success: true, unfurl });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("parses only this server's message links", () => {
    expect(parseMessageUrl(link)).toEqual({ organizationId: 5, channelId: 4, messageId: 41 });
    expect(parseMessageUrl(`${origin}/organizations/5/channels/4`)).toBeUndefined();
    expect(parseMessageUrl("https://elsewhere.example/organizations/5/channels/4?message=41")).toBeUndefined();
    expect(parseMessageUrl("not a url")).toBeUndefined();
  });

  it("fetches the card and shows the author, channel, text and files, linking to the thread", async () => {
    await renderMessage();

    expect(messagesService.unfurl).toHaveBeenCalledWith(4, 41);
    const element = card() as HTMLAnchorElement;
    expect(element).not.toBeNull();
    expect(element.textContent).toContain("Bo Builder");
    expect(element.textContent).toContain("in #design");
    expect(element.textContent).toContain("First line\nSecond line");
    expect(element.textContent).toContain("2 files");
    expect(element.getAttribute("href")).toBe("/organizations/5/channels/4/threads/40?message=41");
  });

  it("leaves the plain link when the viewer can't read the message (404)", async () => {
    (messagesService.unfurl as jest.Mock).mockRejectedValue(new ApiError("Not found", 404, null));
    await renderMessage();

    expect(card()).toBeNull();
    expect(container.textContent).toContain(link);
  });

  it("doesn't even ask for another organization's message", async () => {
    await renderMessage(message, "6");

    expect(messagesService.unfurl).not.toHaveBeenCalled();
    expect(card()).toBeNull();
  });

  it("says a deleted message was deleted", async () => {
    (messagesService.unfurl as jest.Mock).mockResolvedValue({
      success: true,
      unfurl: { id: 41, channel_id: 4, thread_root_id: 40, deleted: true },
    });
    await renderMessage();

    expect(card()?.textContent).toBe(MESSAGE_UNFURL_DELETED_TEXT);
  });

  it("follows the organization's and the user's link preview switches", async () => {
    mockOrganization.current = { link_previews_enabled: false };
    await renderMessage();
    expect(card()).toBeNull();

    mockOrganization.current = null;
    mockUser.current = { id: 9, show_link_previews: false };
    await renderMessage();
    expect(card()).toBeNull();
    expect(messagesService.unfurl).not.toHaveBeenCalled();
  });

  it("gives the author an × that removes it", async () => {
    mockUser.current = { id: 1, show_link_previews: true };
    (messagesService.removeLinkPreview as jest.Mock).mockResolvedValue({ success: true });
    await renderMessage();

    const remove = container.querySelector(
      '[data-testid="message-unfurl-remove"]'
    ) as HTMLButtonElement;
    await act(async () => remove.click());

    expect(messagesService.removeLinkPreview).toHaveBeenCalledWith(3, 7);
    expect(card()).toBeNull();
  });

  it("has no × for anyone else", async () => {
    await renderMessage();

    expect(card()).not.toBeNull();
    expect(container.querySelector('[data-testid="message-unfurl-remove"]')).toBeNull();
  });

  it("takes the link from link_preview notifications", () => {
    let messages: MessageType[] = [{ ...message, message_unfurl_url: null }];
    const setMessages = (update: React.SetStateAction<MessageType[]>) => {
      messages = typeof update === "function" ? update(messages) : update;
    };
    let handle: ((data: { type: string; [key: string]: unknown }) => void) | undefined;

    function Harness() {
      handle = useNotificationHandlers({ channelId: 3, setMessages }).handleNotification;
      return null;
    }
    act(() => root.render(<Harness />));

    act(() =>
      handle!({ type: "link_preview", channel_id: 3, message_id: 7, link_preview: null, message_unfurl_url: link })
    );
    expect(messages[0].message_unfurl_url).toBe(link);

    act(() =>
      handle!({ type: "link_preview", channel_id: 3, message_id: 7, link_preview: null, message_unfurl_url: null })
    );
    expect(messages[0].message_unfurl_url).toBeNull();
  });
});
