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
      received = mixin.received;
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

    render({ channelId: 7, threadRootId: 9 });
    expect(unsubscribe).toHaveBeenCalled();
    expect(create).toHaveBeenLastCalledWith(
      { channel: "TypingChannel", channel_id: 7, thread_root_id: 9 },
      expect.anything()
    );
  });

  it("throttles typing pings and stops once the editor is emptied", () => {
    render({ channelId: 7 });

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
    editorText = "restored draft";
    editor.dispatchEvent(new Event("trix-change"));
    expect(perform).not.toHaveBeenCalled();
  });

  it("sends stop when unmounted mid-typing", () => {
    render({ channelId: 7 });
    type("hi");
    act(() => root.unmount());
    root = createRoot(container);
    expect(perform).toHaveBeenLastCalledWith("stop", {});
    expect(unsubscribe).toHaveBeenCalled();
  });

  it("shows other users until their pings expire", () => {
    render({ channelId: 7 });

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

    act(() => received({ type: "typing", user_id: 1, user_name: "Me" }));
    act(() => received({ type: "typing", user_id: 2, user_name: "Ana" }));
    expect(latest).toEqual([{ id: 2, name: "Ana" }]);

    act(() => received({ type: "stopped_typing", user_id: 2, user_name: "Ana" }));
    expect(latest).toEqual([]);
  });
});
