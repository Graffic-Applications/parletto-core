/**
 * PCORE-874: a message sent on a dead or flaky connection stays in the list
 * as "Sending…", is retried, and reads "Not sent · Tap to retry" when it
 * can't go.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { toast } from "sonner";
import { ApiError } from "../../../app/javascript/react/lib/api";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import {
  bindPendingMessages,
  clearUserPendingMessages,
  discardPendingMessage,
  onPendingMessageSent,
  pendingConversation,
  queuePendingMessage,
  resetPendingMessages,
  retryPendingMessage,
  settlePendingFromBroadcast,
  usePendingMessages,
  wakePendingMessages,
  pendingStorageKey,
  useFailedPendingChannelIds,
  PENDING_MAX_AGE_MS,
  SEND_BUDGET_MS,
  type PendingMessage,
} from "../../../app/javascript/react/lib/pendingMessages";
import { PendingMessageRows } from "../../../app/javascript/react/components/messages/PendingMessageRow";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { create: jest.fn(), replies: jest.fn() },
}));
jest.mock("sonner", () => ({ toast: { info: jest.fn(), error: jest.fn() } }));
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const conversation = pendingConversation("channel", 7);
const sent = (id: number, content = "<div>Hello</div>") =>
  ({ id, content, user_id: 1, channel_id: 7 }) as unknown as Message;
const networkError = () => new ApiError("Failed to fetch", 0, null);

describe("pending messages", () => {
  let container: HTMLDivElement;
  let root: Root;
  let rows: PendingMessage[];
  let delivered: Message[];
  let stopListening: () => void;
  let online: boolean;

  const Harness = () => {
    rows = usePendingMessages(conversation);
    return <PendingMessageRows pending={rows} />;
  };

  const flush = async (ms = 0) => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  };

  const queue = (
    send: jest.Mock,
    onRejected?: jest.Mock,
    content = "<div>Hello</div>"
  ) => {
    act(() => {
      queuePendingMessage({
        conversation,
        content,
        target: { channelId: 7 },
        send,
        onRejected,
      });
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    online = true;
    jest.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    (toast.error as jest.Mock).mockReset();
    delivered = [];
    stopListening = onPendingMessageSent(conversation, (m) => delivered.push(m));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Harness />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    stopListening();
    act(() => resetPendingMessages());
    window.localStorage.clear();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const footer = () =>
    container.querySelector("[data-pending-message]")?.textContent ?? "";

  it("shows the message as Sending… at once and replaces it with the server's", async () => {
    let resolve!: (message: Message) => void;
    const send = jest.fn(() => new Promise<Message>((r) => (resolve = r)));
    queue(send);

    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("sending");
    expect(footer()).toContain("Hello");
    expect(footer()).toContain("Sending…");
    // The same Idempotency-Key the row is keyed by
    expect(send).toHaveBeenCalledWith(rows[0].key, expect.any(AbortSignal));

    await act(async () => resolve(sent(41)));
    await flush();

    expect(rows).toHaveLength(0);
    expect(delivered.map((m) => m.id)).toEqual([41]);
  });

  it("retries a network error with the same key, then sends", async () => {
    const send = jest
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(networkError())
      .mockResolvedValueOnce(sent(42));
    queue(send);
    const key = rows[0].key;
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(rows[0].status).toBe("sending");

    await flush(2_000);
    expect(send).toHaveBeenCalledTimes(2);
    await flush(5_000);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls.map((call) => call[0])).toEqual([key, key, key]);
    expect(rows).toHaveLength(0);
    expect(delivered.map((m) => m.id)).toEqual([42]);
  });

  it("retries a 503 but not a 403, which reads Not sent at once", async () => {
    const onRejected = jest.fn();
    const send = jest
      .fn()
      .mockRejectedValueOnce(new ApiError("Unavailable", 503, null))
      .mockRejectedValue(new ApiError("No access", 403, { errors: ["No access"] }));
    queue(send, onRejected);
    await flush();
    await flush(2_000);

    expect(send).toHaveBeenCalledTimes(2);
    expect(rows[0].status).toBe("failed");
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith("No access");
    expect(footer()).toContain("Not sent · Tap to retry");

    // Not retried by itself, even when the connection comes back
    await flush(SEND_BUDGET_MS);
    act(() => wakePendingMessages());
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("reads Not sent · Tap to retry after the budget, and tapping sends it", async () => {
    const send = jest.fn().mockRejectedValue(networkError());
    queue(send);
    await flush(SEND_BUDGET_MS - 1_000);
    expect(rows[0].status).toBe("sending");
    await flush(1_000);
    expect(rows[0].status).toBe("failed");
    expect(toast.error).not.toHaveBeenCalled();
    const tries = send.mock.calls.length;
    await flush(SEND_BUDGET_MS);
    expect(send).toHaveBeenCalledTimes(tries);

    send.mockResolvedValueOnce(sent(43));
    const retry = container.querySelector<HTMLButtonElement>("[data-pending-retry]")!;
    expect(container.querySelector("[data-pending-delete]")).not.toBeNull();
    await act(async () => retry.click());
    await flush();

    expect(rows).toHaveLength(0);
    expect(delivered.map((m) => m.id)).toEqual([43]);
  });

  it("Delete drops a message that wasn't sent", async () => {
    const send = jest.fn().mockRejectedValue(new ApiError("Gone", 404, null));
    queue(send, jest.fn(() => true));
    await flush();
    expect(rows[0].status).toBe("failed");

    act(() => discardPendingMessage(rows[0].key));
    expect(rows).toHaveLength(0);
    expect(container.textContent).toBe("");
  });

  it("waits while offline and sends when back online", async () => {
    online = false;
    const send = jest.fn().mockResolvedValue(sent(44));
    queue(send);
    await flush(20_000);
    expect(send).not.toHaveBeenCalled();
    expect(rows[0].status).toBe("sending");

    online = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
    });
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(rows).toHaveLength(0);
  });

  it("retries on reconnect what gave up for want of a connection", async () => {
    const send = jest.fn().mockRejectedValue(networkError());
    queue(send);
    await flush(SEND_BUDGET_MS);
    expect(rows[0].status).toBe("failed");

    send.mockResolvedValueOnce(sent(45));
    act(() => wakePendingMessages());
    expect(rows[0].status).toBe("sending");
    await flush();
    expect(rows).toHaveLength(0);
    expect(delivered.map((m) => m.id)).toEqual([45]);
  });

  it("a broadcast that beats the POST takes the row's place: no duplicate", async () => {
    let resolve!: (message: Message) => void;
    const send = jest.fn(() => new Promise<Message>((r) => (resolve = r)));
    queue(send, undefined, "<div>Hello <strong>there</strong></div>");

    // The server's HTML differs; its text is the same
    let settled = false;
    act(() => {
      settled = settlePendingFromBroadcast(conversation, {
        content: '<div class="trix-content">\n  <div>Hello <strong>there</strong></div>\n</div>',
      });
    });
    expect(settled).toBe(true);
    expect(rows).toHaveLength(0);

    // The POST's reply still reaches the list, which merges it by id
    await act(async () => resolve(sent(46)));
    await flush();
    expect(rows).toHaveLength(0);
    expect(delivered.map((m) => m.id)).toEqual([46]);
  });

  it("leaves the row when the broadcast is a different message", () => {
    queue(jest.fn(() => new Promise<Message>(() => {})));
    act(() => {
      settlePendingFromBroadcast(conversation, { content: "<div>Other</div>" });
    });
    expect(rows).toHaveLength(1);
  });

  it("sends a conversation's messages one at a time, in order", async () => {
    const resolvers: Array<(m: Message) => void> = [];
    const first = jest.fn(() => new Promise<Message>((r) => resolvers.push(r)));
    const second = jest.fn().mockResolvedValue(sent(48, "<div>Two</div>"));
    queue(first);
    queue(second, undefined, "<div>Two</div>");
    await flush();
    expect(second).not.toHaveBeenCalled();
    expect(rows).toHaveLength(2);

    await act(async () => resolvers[0](sent(47)));
    await flush();
    expect(second).toHaveBeenCalledTimes(1);
    expect(delivered.map((m) => m.id)).toEqual([47, 48]);
  });

  it("only retries a failed message once", async () => {
    const send = jest.fn().mockRejectedValue(new ApiError("Bad", 422, null));
    queue(send, jest.fn(() => true));
    await flush();
    send.mockResolvedValue(sent(49));
    act(() => {
      retryPendingMessage(rows[0].key);
      retryPendingMessage(rows[0].key);
    });
    await flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(delivered.map((m) => m.id)).toEqual([49]);
  });

  describe("kept on this device (PCORE-882)", () => {
    const create = messagesService.create as jest.Mock;
    const replies = messagesService.replies as jest.Mock;
    const storageKey = pendingStorageKey(1, 3);
    let failedChannels: number[];

    const Sidebar = () => {
      failedChannels = useFailedPendingChannelIds();
      return null;
    };

    // The page dies: memory goes, localStorage stays, and the new page
    // binds the store to the same user and organization
    const reload = () => {
      act(() => resetPendingMessages());
      stopListening = onPendingMessageSent(conversation, (m) => delivered.push(m));
      act(() => bindPendingMessages(1, 3));
    };

    beforeEach(() => {
      create.mockReset();
      replies.mockReset();
      act(() => bindPendingMessages(1, 3));
      const sidebar = document.createElement("div");
      act(() => createRoot(sidebar).render(<Sidebar />));
    });

    const stored = () =>
      JSON.parse(window.localStorage.getItem(storageKey) ?? "[]");

    it("keeps the key, content, target and time of a message on its way", () => {
      queue(jest.fn(() => new Promise<Message>(() => {})), undefined, "<div>Hi <b>you</b></div>");
      expect(stored()).toEqual([
        {
          key: rows[0].key,
          conversation,
          content: "<div>Hi <b>you</b></div>",
          text: "Hi you",
          target: { channelId: 7 },
          createdAt: rows[0].createdAt,
        },
      ]);
    });

    it("brings a message back after a reload as Not sent, without sending it", async () => {
      queue(jest.fn(() => new Promise<Message>(() => {})));
      const { key, createdAt } = rows[0];
      expect(failedChannels).toEqual([]);

      reload();

      expect(rows).toEqual([
        { key, conversation, content: "<div>Hello</div>", status: "failed", createdAt },
      ]);
      expect(footer()).toContain("Not sent · Tap to retry");
      expect(container.querySelector("[data-pending-delete]")).not.toBeNull();
      expect(failedChannels).toEqual([7]);

      // Not even when the connection comes back
      act(() => wakePendingMessages());
      await flush(SEND_BUDGET_MS);
      expect(create).not.toHaveBeenCalled();
    });

    it("retries with the same key, so a send the server had is not posted twice", async () => {
      queue(jest.fn(() => new Promise<Message>(() => {})));
      const key = rows[0].key;
      reload();

      create.mockResolvedValue({ success: true, message: sent(50) });
      const retry = container.querySelector<HTMLButtonElement>("[data-pending-retry]")!;
      await act(async () => retry.click());
      await flush();

      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith(
        7,
        { content: "<div>Hello</div>" },
        { idempotencyKey: key, signal: expect.any(AbortSignal) }
      );
      expect(rows).toHaveLength(0);
      expect(delivered.map((m) => m.id)).toEqual([50]);
      expect(window.localStorage.getItem(storageKey)).toBeNull();
      expect(failedChannels).toEqual([]);
    });

    it("retries a thread reply to its thread, also in the channel", async () => {
      act(() => {
        queuePendingMessage({
          conversation: pendingConversation("thread", 90),
          content: "<div>Reply</div>",
          target: { channelId: 7, rootId: 90, alsoInChannel: true },
          send: jest.fn(() => new Promise<Message>(() => {})),
        });
      });
      reload();
      replies.mockResolvedValue({ success: true, message: sent(51) });
      const [entry] = JSON.parse(window.localStorage.getItem(storageKey)!);
      await act(async () => retryPendingMessage(entry.key));
      await flush();

      expect(replies).toHaveBeenCalledWith(
        7,
        90,
        { content: "<div>Reply</div>", also_in_channel: true },
        { idempotencyKey: entry.key, signal: expect.any(AbortSignal) }
      );
      // A thread's is not the channel's pencil
      expect(failedChannels).toEqual([]);
    });

    it("Delete removes it for good", () => {
      queue(jest.fn(() => new Promise<Message>(() => {})));
      reload();
      act(() => discardPendingMessage(rows[0].key));
      expect(window.localStorage.getItem(storageKey)).toBeNull();
      reload();
      expect(rows).toHaveLength(0);
    });

    it("drops messages older than 7 days", () => {
      queue(jest.fn(() => new Promise<Message>(() => {})));
      act(() => resetPendingMessages());
      jest.setSystemTime(Date.now() + PENDING_MAX_AGE_MS + 1_000);
      act(() => bindPendingMessages(1, 3));
      expect(rows).toHaveLength(0);
      expect(window.localStorage.getItem(storageKey)).toBeNull();
    });

    it("keeps them per user and organization", () => {
      queue(jest.fn(() => new Promise<Message>(() => {})));
      act(() => resetPendingMessages());
      act(() => bindPendingMessages(1, 4));
      expect(rows).toHaveLength(0);
      act(() => resetPendingMessages());
      act(() => bindPendingMessages(2, 3));
      expect(rows).toHaveLength(0);
      act(() => resetPendingMessages());
      act(() => bindPendingMessages(1, 3));
      expect(rows).toHaveLength(1);
    });

    it("signing out clears them", () => {
      queue(jest.fn(() => new Promise<Message>(() => {})));
      window.localStorage.setItem(pendingStorageKey(1, 4), "[]");
      window.localStorage.setItem(pendingStorageKey(2, 3), "[]");
      act(() => clearUserPendingMessages(1));

      expect(rows).toHaveLength(0);
      expect(window.localStorage.getItem(storageKey)).toBeNull();
      expect(window.localStorage.getItem(pendingStorageKey(1, 4))).toBeNull();
      // Someone else's on this browser are theirs
      expect(window.localStorage.getItem(pendingStorageKey(2, 3))).toBe("[]");
      reload();
      expect(rows).toHaveLength(0);
    });

    it("keeps a message sent before the organization was known", () => {
      act(() => resetPendingMessages());
      queue(jest.fn(() => new Promise<Message>(() => {})));
      expect(window.localStorage.getItem(storageKey)).toBeNull();
      act(() => bindPendingMessages(1, 3));
      expect(stored()).toHaveLength(1);
    });
  });
});
