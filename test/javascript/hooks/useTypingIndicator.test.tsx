/**
 * Tests for typing indicators over TypingChannel (GH #13).
 */
import React, { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  formatTypingText,
  TYPING_EXPIRY_MS,
  TYPING_PING_INTERVAL_MS,
  TypingUser,
  useTypingIndicator,
} from "../../../app/javascript/react/lib/hooks/useTypingIndicator";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("formatTypingText", () => {
  const ana = { id: 2, name: "Ana" };
  const ben = { id: 3, name: "Ben" };
  const cy = { id: 4, name: "Cy" };

  it("returns null when nobody is typing", () => {
    expect(formatTypingText([])).toBeNull();
  });

  it("names one or two typists", () => {
    expect(formatTypingText([ana])).toBe("Ana is typing…");
    expect(formatTypingText([ana, ben])).toBe("Ana and Ben are typing…");
  });

  it("summarises three or more", () => {
    expect(formatTypingText([ana, ben, cy])).toBe("Several people are typing…");
  });
});

describe("useTypingIndicator", () => {
  let container: HTMLDivElement;
  let root: Root;
  let received: (data: unknown) => void;
  let connected: () => void;
  let disconnected: () => void;
  let editor: HTMLElement & { editor?: unknown };
  let editorText: string;
  let latest: TypingUser[];
  const create = jest.fn();
  const perform = jest.fn();
  const unsubscribe = jest.fn();

  const Harness: React.FC<{ channelId: number; threadRootId?: number }> = ({
    channelId,
    threadRootId,
  }) => {
    const ref = useRef<HTMLDivElement>(null);
    latest = useTypingIndicator({ channelId, threadRootId, containerRef: ref });
    return (
      <div ref={ref}>
        {React.createElement("trix-editor", { tabIndex: 0 })}
      </div>
    );
  };

  // The server confirms the subscription (ActionCable calls `connected`)
  const confirm = () => act(() => connected());

  const render = (props: { channelId: number; threadRootId?: number }) => {
    act(() => {
      root.render(<Harness {...props} />);
    });
    editor = container.querySelector("trix-editor") as HTMLElement;
    editor.editor = { getDocument: () => ({ toString: () => editorText }) };
  };

  const type = (text: string) => {
    editorText = text;
    editor.focus();
    editor.dispatchEvent(new Event("trix-change"));
  };

  beforeEach(() => {
    jest.useFakeTimers();
    editorText = "";
    perform.mockReset();
    unsubscribe.mockReset();
    create.mockReset().mockImplementation((_params, mixin) => {
      ({ received, connected, disconnected } = mixin);
      return { perform, unsubscribe };
    });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  it("subscribes to the channel, or to the thread when given a root", () => {
    render({ channelId: 7 });
    expect(create).toHaveBeenLastCalledWith(
      { channel: "TypingChannel", channel_id: 7 },
      expect.anything()
    );
    confirm();

    render({ channelId: 7, threadRootId: 9 });
    expect(unsubscribe).toHaveBeenCalled();
    expect(create).toHaveBeenLastCalledWith(
      { channel: "TypingChannel", channel_id: 7, thread_root_id: 9 },
      expect.anything()
    );
  });

  it("throttles typing pings and stops once the editor is emptied", () => {
    render({ channelId: 7 });
    confirm();

    type("h");
    type("he");
    expect(perform).toHaveBeenCalledTimes(1);
    expect(perform).toHaveBeenLastCalledWith("typing", {});

    jest.advanceTimersByTime(TYPING_PING_INTERVAL_MS);
    type("hel");
    expect(perform).toHaveBeenCalledTimes(2);

    type("");
    expect(perform).toHaveBeenLastCalledWith("stop", {});

    // Nothing more to stop
    type("");
    expect(perform).toHaveBeenCalledTimes(3);
  });

  it("does not ping for changes made while the editor is not focused", () => {
    render({ channelId: 7 });
    confirm();
    editorText = "restored draft";
    editor.dispatchEvent(new Event("trix-change"));
    expect(perform).not.toHaveBeenCalled();
  });

  // PCORE-519: the server runs a connection's commands on a thread pool, so
  // any command it can get before the subscribe, or after the unsubscribe,
  // logs "Unable to find subscription" with a backtrace.
  describe("subscription lifecycle", () => {
    it("unsubscribes without a stop when switching channels mid-typing", () => {
      render({ channelId: 7 });
      confirm();
      type("hi");
      expect(perform).toHaveBeenCalledTimes(1);

      // TypingChannel#unsubscribed announces stopped_typing instead
      render({ channelId: 8 });
      expect(perform).toHaveBeenCalledTimes(1);
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    });

    it("does not ping before the subscription is confirmed", () => {
      render({ channelId: 7 });
      type("h");
      type("");
      expect(perform).not.toHaveBeenCalled();

      confirm();
      type("he");
      expect(perform).toHaveBeenCalledWith("typing", {});
    });

    it("unsubscribes an unconfirmed subscription only once it is confirmed", () => {
      render({ channelId: 7 });
      const first = { received, connected };
      render({ channelId: 8 });
      expect(unsubscribe).not.toHaveBeenCalled();

      // Its pings are not shown, and it goes once the server has it
      act(() => first.received({ type: "typing", user_id: 2, user_name: "Ana" }));
      expect(latest).toEqual([]);
      act(() => first.connected());
      expect(unsubscribe).toHaveBeenCalledTimes(1);
    });

    it("never unsubscribes a subscription that was not confirmed", () => {
      // Rejected (ActionCable forgets it and never calls `connected`)
      render({ channelId: 7 });
      act(() => root.unmount());
      root = createRoot(container);
      expect(unsubscribe).not.toHaveBeenCalled();
      expect(perform).not.toHaveBeenCalled();
    });

    it("stops pinging while disconnected and pings again once resubscribed", () => {
      render({ channelId: 7 });
      confirm();
      type("h");
      expect(perform).toHaveBeenCalledTimes(1);

      act(() => disconnected());
      jest.advanceTimersByTime(TYPING_PING_INTERVAL_MS);
      type("he");
      type("");
      expect(perform).toHaveBeenCalledTimes(1);

      // The server announced stopped_typing when the socket dropped, so the
      // next keystroke after the resubscribe pings straight away
      confirm();
      type("hel");
      expect(perform).toHaveBeenCalledTimes(2);
      expect(perform).toHaveBeenLastCalledWith("typing", {});
    });
  });

  it("shows other users until their pings expire", () => {
    render({ channelId: 7 });
    confirm();

    act(() => received({ type: "typing", user_id: 2, user_name: "Ana" }));
    expect(latest).toEqual([{ id: 2, name: "Ana" }]);

    // A fresh ping keeps the entry alive
    act(() => jest.advanceTimersByTime(TYPING_EXPIRY_MS - 1000));
    act(() => received({ type: "typing", user_id: 2, user_name: "Ana" }));
    act(() => jest.advanceTimersByTime(TYPING_EXPIRY_MS - 1000));
    expect(latest).toEqual([{ id: 2, name: "Ana" }]);

    act(() => jest.advanceTimersByTime(1000));
    expect(latest).toEqual([]);
  });

  it("drops a user on stopped_typing and ignores the current user", () => {
    render({ channelId: 7 });
    confirm();

    act(() => received({ type: "typing", user_id: 1, user_name: "Me" }));
    act(() => received({ type: "typing", user_id: 2, user_name: "Ana" }));
    expect(latest).toEqual([{ id: 2, name: "Ana" }]);

    act(() => received({ type: "stopped_typing", user_id: 2, user_name: "Ana" }));
    expect(latest).toEqual([]);
  });
});
