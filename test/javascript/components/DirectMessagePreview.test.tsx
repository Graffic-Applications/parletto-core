/**
 * The phone's DMs tab shows each conversation's last message under its name
 * with its time, as Slack mobile's DMs (PCORE-880): "You: " for the user's
 * own, what an attachment-only message carries, the name bold when unread,
 * and a new message's event changes the row without refetching.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DirectMessagesPage } from "../../../app/javascript/react/components/pages/DirectMessagesPage";
import { Channel, LastMessage } from "../../../app/javascript/react/types";
import { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" } }),
}));

let mockUnreadCounts: Record<number, number> = {};
const mockHandlers: ((data: NotificationData) => void)[] = [];
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ unreadCounts: mockUnreadCounts }),
  useNotificationSubscription: (handler: (data: unknown) => void) => {
    mockHandlers.push(handler);
  },
}));

let mockDirectMessages: Partial<Channel>[] = [];
jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useDirectMessages: () => ({ data: mockDirectMessages, isLoading: false }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = (overrides: Partial<LastMessage>): LastMessage => ({
  id: 100,
  user_id: 2,
  preview: "",
  created_at: new Date().toISOString(),
  kind: "text",
  ...overrides,
});

const dm = (id: number, name: string, last_message: LastMessage | null): Partial<Channel> => ({
  id,
  name,
  kind: "direct_message",
  dm_user_ids: [id],
  last_message_at: last_message?.created_at ?? null,
  last_message,
});

describe("DMs tab last message preview", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    mockUnreadCounts = {};
    mockHandlers.length = 0;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <DirectMessagesPage />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const row = (id: number) => container.querySelector<HTMLElement>(`[data-dm-row="${id}"]`)!;
  const preview = (id: number) => row(id).querySelector("[data-dm-preview]")?.textContent ?? null;
  const time = (id: number) => row(id).querySelector("[data-dm-time]")?.textContent ?? null;
  const emit = async (data: Record<string, unknown>) => {
    await act(async () => {
      // The latest render's handler, as useNotificationSubscription keeps it
      mockHandlers[mockHandlers.length - 1](data as NotificationData);
    });
  };

  it("shows the text with the time, You: for own messages, and what attachments are", async () => {
    const tenFifteen = new Date();
    tenFifteen.setHours(10, 15, 0, 0);
    mockDirectMessages = [
      dm(2, "Grace", message({ id: 9, preview: "see you at 3, @Ada", created_at: tenFifteen.toISOString() })),
      dm(3, "Alan", message({ id: 8, user_id: 1, preview: "on my way" })),
      dm(4, "Linus", message({ id: 7, kind: "photo" })),
      dm(5, "Barbara", message({ id: 6, user_id: 1, kind: "voice_clip" })),
      dm(6, "Edsger", message({ id: 5, kind: "file" })),
      dm(7, "Donald", message({ id: 4, kind: "poll", preview: "Lunch?" })),
      dm(8, "Frances", message({ id: 3, kind: "photo", preview: "Look" })),
      dm(9, "Ken", null),
    ];

    await render();

    expect(preview(2)).toBe("see you at 3, @Ada");
    expect(time(2)).toMatch(/^10:15/);
    expect(preview(3)).toBe("You: on my way");
    expect(preview(4)).toBe("📷 Photo");
    expect(preview(5)).toBe("You: 🎤 Voice clip");
    expect(preview(6)).toBe("📎 File");
    expect(preview(7)).toBe("📊 Poll: Lunch?");
    expect(preview(8)).toBe("Look");
    // No message yet: just the name
    expect(preview(9)).toBeNull();
    expect(time(9)).toBeNull();
  });

  it("puts unread conversations' names in bold with the badge on the preview line", async () => {
    mockDirectMessages = [
      dm(2, "Grace", message({ id: 9, preview: "ping" })),
      dm(3, "Alan", message({ id: 8, preview: "pong" })),
    ];
    mockUnreadCounts = { 2: 3 };

    await render();

    const name = row(2).querySelector("[data-dm-unread]")!;
    expect(name.textContent).toBe("Grace");
    expect(name.className).toContain("font-bold");
    expect(row(2).querySelector("[data-dm-preview]")!.parentElement!.textContent).toContain(
      "3 unread messages"
    );
    expect(row(3).querySelector("[data-dm-unread]")).toBeNull();
  });

  it("changes the preview and time when a message comes in, and only that row", async () => {
    mockDirectMessages = [
      dm(2, "Grace", message({ id: 9, preview: "old news", created_at: "2026-01-05T10:00:00Z" })),
      dm(3, "Alan", message({ id: 8, preview: "untouched" })),
    ];
    await render();
    expect(preview(2)).toBe("old news");
    const before = time(2);

    const justNow = new Date();
    justNow.setHours(9, 41, 0, 0);
    await emit({
      type: "new_message",
      channel_id: 2,
      last_message: message({ id: 12, preview: "fresh", created_at: justNow.toISOString() }),
    });
    expect(preview(2)).toBe("fresh");
    expect(time(2)).not.toBe(before);
    expect(time(2)).toMatch(/^9:41|^09:41/);

    // The user's own, sent here or on another device
    await emit({
      type: "own_message",
      channel_id: 2,
      last_message: message({ id: 13, user_id: 1, kind: "photo" }),
    });
    expect(preview(2)).toBe("You: 📷 Photo");
    expect(preview(3)).toBe("untouched");

    // A channel's message (no last_message) changes nothing
    await emit({ type: "new_message", channel_id: 3 });
    expect(preview(3)).toBe("untouched");
  });

  it("refetches the list when the message shown is deleted or edited", async () => {
    mockDirectMessages = [dm(2, "Grace", message({ id: 9, preview: "oops" }))];
    await render();
    const invalidate = jest.spyOn(queryClient, "invalidateQueries");

    await emit({ type: "message_delete", channel_id: 2, message_id: 5 });
    expect(invalidate).not.toHaveBeenCalled();

    await emit({ type: "message_delete", channel_id: 2, message_id: 9 });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["directMessages", 7] });
  });
});
