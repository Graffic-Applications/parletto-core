/**
 * PCORE-874: a message sent on a dead or flaky connection stays in the list
 * as "Sending…", is retried, and reads "Not sent · Tap to retry" when it
 * can't go.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { toast } from "sonner";
import { ApiError } from "../../../app/javascript/react/lib/api";
import {
  discardPendingMessage,
  onPendingMessageSent,
  pendingConversation,
  queuePendingMessage,
  resetPendingMessages,
  retryPendingMessage,
  settlePendingFromBroadcast,
  usePendingMessages,
  wakePendingMessages,
  SEND_BUDGET_MS,
  type PendingMessage,
} from "../../../app/javascript/react/lib/pendingMessages";
import { PendingMessageRows } from "../../../app/javascript/react/components/messages/PendingMessageRow";
import type { Message } from "../../../app/javascript/react/types";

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
      queuePendingMessage({ conversation, content, send, onRejected });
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
});
