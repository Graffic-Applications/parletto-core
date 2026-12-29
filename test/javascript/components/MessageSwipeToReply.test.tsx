/**
 * Slack's swipe to reply (PCORE-844): on a touch screen, a message row
 * dragged to the right past SWIPE_OPEN_PX opens its thread to reply in it.
 * A short drag, a vertical one, a mouse drag or one in the thread panel
 * does nothing, and with Reduce motion the row stays put while the icon
 * still shows. A haptic tick (PCORE-859) marks the threshold, once per
 * swipe, and the long press's sheet opening.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";
import { hapticTick } from "../../../app/javascript/react/lib/utils/haptics";
import { PHONE_LAYOUT_QUERY } from "../../../app/javascript/react/components/messages/Message";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/lib/utils/haptics", () => ({
  hapticTick: jest.fn(),
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

const message = (overrides: Partial<MessageType> = {}) =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 2,
    user: { id: 2, name: "Bea" },
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-11-12T10:00:00Z",
    updated_at: "2026-11-12T10:00:00Z",
    reactions: [],
    reply_count: 0,
    ...overrides,
  }) as unknown as MessageType;

describe("Swipe a message to reply in its thread", () => {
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
    delete document.documentElement.dataset.reducedMotion;
    jest.mocked(hapticTick).mockClear();
  });

  const render = (
    props: Partial<React.ComponentProps<typeof Message>> = {},
    overrides: Partial<MessageType> = {}
  ) => {
    const onViewThread = jest.fn().mockResolvedValue(undefined);
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <Message
              message={message(overrides)}
              onViewThread={onViewThread}
              {...props}
            />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    return onViewThread;
  };

  const row = () => container.querySelector<HTMLElement>("article[data-message-id='12']")!;
  const icon = () => container.querySelector<HTMLElement>("[data-swipe-reply-icon]")!;
  const text = () => row().querySelector(".message-prose")!;

  const pointer = (
    type: string,
    clientX: number,
    clientY = 100,
    pointerType = "touch"
  ) => {
    const event = new MouseEvent(type, { bubbles: true, clientX, clientY });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    Object.defineProperty(event, "pointerId", { value: 1 });
    text().dispatchEvent(event);
  };

  // Down, then the finger's way there in steps, without letting go
  const drag = (dx: number, dy = 0, pointerType = "touch") =>
    act(() => {
      pointer("pointerdown", 100, 100, pointerType);
      for (const step of [0.25, 0.5, 0.75, 1]) {
        pointer("pointermove", 100 + dx * step, 100 + dy * step, pointerType);
      }
    });
  const release = (dx: number, dy = 0, pointerType = "touch") =>
    act(() => pointer("pointerup", 100 + dx, 100 + dy, pointerType));

  it("opens the thread when let go past the threshold, and snaps back", () => {
    const onViewThread = render();

    drag(70);
    expect(row().style.transform).toBe("translateX(70px)");
    expect(icon().dataset.swipeReplyIcon).toBe("ready");
    // The icon stays at the left edge as the row moves
    expect(icon().style.transform).toBe("translateX(-70px)");

    release(70);
    expect(onViewThread).toHaveBeenCalledWith(12);
    expect(row().style.transform).toBe("");
    expect(icon().dataset.swipeReplyIcon).toBe("idle");
  });

  it("follows the finger no further than the cap", () => {
    render();
    drag(200);
    expect(row().style.transform).toBe("translateX(72px)");
  });

  it("shows the icon from 40px on, and snaps back without opening before 56px", () => {
    const onViewThread = render();

    drag(30);
    expect(icon().dataset.swipeReplyIcon).toBe("idle");
    expect(row().style.transform).toBe("translateX(30px)");
    release(30);
    expect(onViewThread).not.toHaveBeenCalled();
    expect(row().style.transform).toBe("");

    drag(48);
    expect(icon().dataset.swipeReplyIcon).toBe("shown");
    release(48);
    expect(onViewThread).not.toHaveBeenCalled();
  });

  it("leaves a mostly vertical move to the scroll", () => {
    const onViewThread = render();

    drag(70, 120);
    expect(row().style.transform).toBe("");
    release(70, 120);
    expect(onViewThread).not.toHaveBeenCalled();
  });

  it("does nothing for a leftward drag", () => {
    const onViewThread = render();
    drag(-70);
    release(-70);
    expect(row().style.transform).toBe("");
    expect(onViewThread).not.toHaveBeenCalled();
  });

  it("is touch only: a mouse drag does nothing", () => {
    const onViewThread = render();
    drag(70, 0, "mouse");
    release(70, 0, "mouse");
    expect(row().style.transform).toBe("");
    expect(onViewThread).not.toHaveBeenCalled();
  });

  it("does nothing on a cancelled pointer (the browser took the gesture)", () => {
    const onViewThread = render();
    drag(70);
    act(() => pointer("pointercancel", 170));
    expect(onViewThread).not.toHaveBeenCalled();
    expect(row().style.transform).toBe("");
  });

  it("doesn't slide in the thread panel or on a deleted message", () => {
    let onViewThread = render({ inThreadPanel: true });
    drag(70);
    release(70);
    expect(onViewThread).not.toHaveBeenCalled();

    onViewThread = render({}, { deleted: true });
    drag(70);
    release(70);
    expect(onViewThread).not.toHaveBeenCalled();
  });

  it("isn't a swipe after the finger stayed down for a long press", () => {
    jest.useFakeTimers();
    try {
      const onViewThread = render();
      act(() => pointer("pointerdown", 100));
      act(() => jest.advanceTimersByTime(600));
      act(() => pointer("pointermove", 170));
      release(70);
      expect(row().style.transform).toBe("");
      expect(onViewThread).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("swallows the click the swipe's finger makes", () => {
    render();
    const onClick = jest.fn();
    text().addEventListener("click", onClick);
    drag(70);
    release(70);
    act(() => {
      text().dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onClick).not.toHaveBeenCalled();
  });

  it("with Reduce motion keeps the row in place, shows the icon and still opens", () => {
    document.documentElement.dataset.reducedMotion = "";
    const onViewThread = render();

    drag(70);
    expect(row().style.transform).toBe("");
    expect(row().style.transition).toBe("");
    expect(icon().dataset.swipeReplyIcon).toBe("ready");

    release(70);
    expect(onViewThread).toHaveBeenCalledWith(12);
    expect(row().style.transition).toBe("");
  });

  it("system messages have no swipe", () => {
    const onViewThread = render(
      {},
      { kind: "system_join", content: "<div>Bea joined</div>" } as Partial<MessageType>
    );
    expect(container.querySelector("[data-swipe-reply-icon]")).toBeNull();
    const line = container.querySelector("article")!;
    act(() => {
      for (const [type, x] of [["pointerdown", 100], ["pointermove", 170], ["pointerup", 170]] as const) {
        const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 });
        Object.defineProperty(event, "pointerType", { value: "touch" });
        line.dispatchEvent(event);
      }
    });
    expect(onViewThread).not.toHaveBeenCalled();
  });

  it("ticks once as the swipe passes the threshold, not again while held", () => {
    render();
    drag(48);
    expect(hapticTick).not.toHaveBeenCalled();

    act(() => pointer("pointermove", 170));
    expect(hapticTick).toHaveBeenCalledWith("select");
    // Back under it and over again in the same swipe
    act(() => pointer("pointermove", 130));
    act(() => pointer("pointermove", 172));
    release(72);
    expect(hapticTick).toHaveBeenCalledTimes(1);

    // The next swipe ticks again; a tap never does
    drag(70);
    release(70);
    act(() => {
      pointer("pointerdown", 100);
      pointer("pointerup", 100);
    });
    expect(hapticTick).toHaveBeenCalledTimes(2);
  });

  it("ticks when a long press opens the sheet, not on a tap", () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = jest.fn((query: string) => ({
      matches: query === PHONE_LAYOUT_QUERY,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    jest.useFakeTimers();
    const press = (ms: number) => {
      const target = text();
      const at = [{ clientX: 100, clientY: 100, target }];
      for (const [type, touches] of [["touchstart", at], ["touchend", []]] as const) {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "touches", { value: touches });
        Object.defineProperty(event, "changedTouches", { value: at });
        act(() => {
          target.dispatchEvent(event);
        });
        if (type === "touchstart") act(() => jest.advanceTimersByTime(ms));
      }
    };
    try {
      render();
      press(100);
      expect(hapticTick).not.toHaveBeenCalled();

      press(600);
      expect(hapticTick).toHaveBeenCalledTimes(1);
      expect(hapticTick).toHaveBeenCalledWith("impact");
    } finally {
      jest.useRealTimers();
      window.matchMedia = originalMatchMedia;
    }
  });
});
