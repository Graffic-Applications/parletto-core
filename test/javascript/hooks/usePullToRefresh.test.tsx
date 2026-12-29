/**
 * PCORE-727: the phone app and an installed web app have no reload, so the
 * channel list, Inbox, Threads and the dashboard refresh on a pull down at
 * the top: past the threshold, once per pull, and not when the finger goes
 * back up, sideways, or starts below the top. Letting go past the threshold
 * gives a haptic tick (PCORE-859).
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  PULL_THRESHOLD_PX,
  PullStatus,
  UPDATED_SHOWN_MS,
  usePullToRefresh,
} from "../../../app/javascript/react/lib/hooks/usePullToRefresh";
import { hapticTick } from "../../../app/javascript/react/lib/utils/haptics";

jest.mock("../../../app/javascript/react/lib/utils/haptics", () => ({
  hapticTick: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no Touch; an event with the touches the hook reads
const touch = (
  target: Element,
  type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
  points: { x?: number; y: number }[] = []
) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touches = points.map(({ x = 100, y }) => ({ clientX: x, clientY: y }));
  Object.defineProperty(event, "touches", { value: touches });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

// The hook moves the content half the finger's travel
const PAST = PULL_THRESHOLD_PX * 2 + 20;
const SHORT = PULL_THRESHOLD_PX;

describe("usePullToRefresh", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onRefresh: jest.Mock;
  let state: { distance: number; status: PullStatus };
  let resolveRefresh: () => void;

  function Scroller({ enabled = true }: { enabled?: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    state = usePullToRefresh(ref, onRefresh, { enabled });
    return <div ref={ref} data-scroller />;
  }

  const scroller = () => container.querySelector("[data-scroller]") as HTMLDivElement;

  const render = (enabled = true) =>
    act(() => {
      root.render(<Scroller enabled={enabled} />);
    });

  const pull = (to: number, from = 100) => {
    touch(scroller(), "touchstart", [{ y: from }]);
    touch(scroller(), "touchmove", [{ y: from + 10 }]);
    touch(scroller(), "touchmove", [{ y: from + to }]);
    touch(scroller(), "touchend");
  };

  // Lets the refresh's promise chain run
  const flush = () => act(async () => {});

  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(hapticTick).mockClear();
    onRefresh = jest.fn(
      () => new Promise<void>((resolve) => (resolveRefresh = resolve))
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  it("refreshes once when let go past the threshold, then shows Updated", async () => {
    render();
    touch(scroller(), "touchstart", [{ y: 100 }]);
    const move = touch(scroller(), "touchmove", [{ y: 100 + PAST }]);
    // The browser's own pull (a reload of the whole page) is held back
    expect(move.defaultPrevented).toBe(true);
    expect(state.status).toBe("ready");
    expect(state.distance).toBeGreaterThanOrEqual(PULL_THRESHOLD_PX);

    // Nothing until the finger lets go
    expect(hapticTick).not.toHaveBeenCalled();

    touch(scroller(), "touchend");
    await flush();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(hapticTick).toHaveBeenCalledTimes(1);
    expect(hapticTick).toHaveBeenCalledWith("impact");
    expect(state.status).toBe("refreshing");
    expect(state.distance).toBe(0);

    // A second pull while it runs asks for nothing more
    pull(PAST);
    await flush();
    expect(onRefresh).toHaveBeenCalledTimes(1);

    await act(async () => resolveRefresh());
    expect(state.status).toBe("done");

    act(() => jest.advanceTimersByTime(UPDATED_SHOWN_MS));
    expect(state.status).toBe("idle");

    // Then a new pull refreshes again
    pull(PAST);
    await flush();
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });

  it("does not refresh when let go before the threshold", async () => {
    render();
    touch(scroller(), "touchstart", [{ y: 100 }]);
    touch(scroller(), "touchmove", [{ y: 100 + SHORT }]);
    expect(state.status).toBe("pulling");
    touch(scroller(), "touchend");
    await flush();

    expect(onRefresh).not.toHaveBeenCalled();
    expect(hapticTick).not.toHaveBeenCalled();
    expect(state).toEqual({ distance: 0, status: "idle" });
  });

  it("cancels when the finger goes back up past where it started", async () => {
    render();
    touch(scroller(), "touchstart", [{ y: 100 }]);
    touch(scroller(), "touchmove", [{ y: 100 + PAST }]);
    expect(state.status).toBe("ready");
    const up = touch(scroller(), "touchmove", [{ y: 90 }]);
    // The rest of the touch scrolls as usual
    expect(up.defaultPrevented).toBe(false);
    expect(state).toEqual({ distance: 0, status: "idle" });
    touch(scroller(), "touchmove", [{ y: 100 + PAST }]);
    touch(scroller(), "touchend");
    await flush();

    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("leaves an upward scroll and a sideways swipe alone", async () => {
    render();
    touch(scroller(), "touchstart", [{ y: 300 }]);
    const scroll = touch(scroller(), "touchmove", [{ y: 280 }]);
    touch(scroller(), "touchmove", [{ y: 300 + PAST }]);
    touch(scroller(), "touchend");

    touch(scroller(), "touchstart", [{ x: 100, y: 100 }]);
    touch(scroller(), "touchmove", [{ x: 160, y: 120 }]);
    touch(scroller(), "touchmove", [{ x: 160, y: 100 + PAST }]);
    touch(scroller(), "touchend");
    await flush();

    expect(scroll.defaultPrevented).toBe(false);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(state.status).toBe("idle");
  });

  it("does not pull a list scrolled down from the top", async () => {
    render();
    scroller().scrollTop = 200;
    pull(PAST);
    await flush();

    expect(onRefresh).not.toHaveBeenCalled();
    expect(state.status).toBe("idle");
  });

  it("does nothing while disabled (a computer)", async () => {
    render(false);
    pull(PAST);
    await flush();

    expect(onRefresh).not.toHaveBeenCalled();
    expect(state.status).toBe("idle");
  });

  it("shows Updated after a refresh that failed too", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    onRefresh.mockRejectedValueOnce(new Error("offline"));
    render();
    pull(PAST);
    await flush();

    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(state.status).toBe("done");
    error.mockRestore();
  });
});
