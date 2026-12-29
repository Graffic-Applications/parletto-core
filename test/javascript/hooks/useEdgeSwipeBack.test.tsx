/**
 * PCORE-867: on a phone a touch that starts at the left edge and drags right
 * goes back one level, as in Slack: the screen follows the finger (capped),
 * past the threshold it ticks once and goes back on release, any earlier it
 * snaps back. A touch further in, a vertical one, or one with nowhere to go
 * back to is left alone, and swipe to reply leaves the edge to it.
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  EDGE_BACK_MAX_PX,
  EDGE_BACK_THRESHOLD_PX,
  EDGE_BACK_ZONE_PX,
  startsAtBackEdge,
  useEdgeSwipeBack,
} from "../../../app/javascript/react/lib/hooks/useEdgeSwipeBack";
import { hapticTick } from "../../../app/javascript/react/lib/utils/haptics";
import {
  canGoBack,
  goBack,
  onShellBack,
} from "../../../app/javascript/react/lib/utils/shellBack";

jest.mock("../../../app/javascript/react/lib/utils/haptics", () => ({
  hapticTick: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no Touch; an event with the touches the hook reads
const touch = (
  type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
  points: { x: number; y?: number }[] = [],
  target: Element = document.body
) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touches = points.map(({ x, y = 300 }) => ({ clientX: x, clientY: y }));
  Object.defineProperty(event, "touches", { value: touches });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

// jsdom lays nothing out: these count as on screen
const showing = (element: Element) => {
  element.getClientRects = () => [{}] as unknown as DOMRectList;
};

describe("useEdgeSwipeBack", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onBack: jest.Mock;
  let backable: boolean;

  function Screen({ enabled = true }: { enabled?: boolean }) {
    const contentRef = useRef<HTMLElement>(null);
    useEdgeSwipeBack({
      enabled,
      contentRef,
      canGoBack: () => backable,
      onBack,
    });
    return <main ref={contentRef} />;
  }

  const content = () => container.querySelector("main") as HTMLElement;

  const render = (enabled = true) =>
    act(() => {
      root.render(<Screen enabled={enabled} />);
    });

  // A finger from +from+ dragged +dx+ right (and +dy+ down), let go
  const swipe = (dx: number, { from = 8, dy = 0, end = true } = {}) => {
    touch("touchstart", [{ x: from }]);
    touch("touchmove", [{ x: from + 12, y: 300 + dy / 4 }]);
    const last = touch("touchmove", [{ x: from + dx, y: 300 + dy }]);
    if (end) touch("touchend");
    return last;
  };

  beforeEach(() => {
    jest.mocked(hapticTick).mockClear();
    onBack = jest.fn();
    backable = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete document.documentElement.dataset.reducedMotion;
  });

  it("follows the finger, capped, and goes back past the threshold", () => {
    render();
    const move = swipe(EDGE_BACK_MAX_PX + 60, { end: false });

    expect(move.defaultPrevented).toBe(true);
    expect(content().style.translate).toBe(`${EDGE_BACK_MAX_PX}px 0`);
    expect(onBack).not.toHaveBeenCalled();

    touch("touchend");
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(content().style.translate).toBe("");
  });

  it("ticks once at the threshold, not again when the finger comes back over it", () => {
    render();
    touch("touchstart", [{ x: 5 }]);
    touch("touchmove", [{ x: 5 + EDGE_BACK_THRESHOLD_PX + 5 }]);
    touch("touchmove", [{ x: 5 + EDGE_BACK_THRESHOLD_PX - 20 }]);
    touch("touchmove", [{ x: 5 + EDGE_BACK_THRESHOLD_PX + 10 }]);
    touch("touchend");

    expect(hapticTick).toHaveBeenCalledTimes(1);
    expect(hapticTick).toHaveBeenCalledWith("select");
  });

  it("snaps back without going back when let go early", () => {
    render();
    swipe(EDGE_BACK_THRESHOLD_PX - 20, { end: false });
    expect(content().style.translate).toBe(`${EDGE_BACK_THRESHOLD_PX - 20}px 0`);

    touch("touchend");
    expect(onBack).not.toHaveBeenCalled();
    expect(content().style.translate).toBe("");
    expect(content().style.transition).toContain("translate");
    expect(hapticTick).not.toHaveBeenCalled();
  });

  it("snaps back when the touch is cancelled past the threshold", () => {
    render();
    swipe(EDGE_BACK_THRESHOLD_PX + 10, { end: false });
    touch("touchcancel");

    expect(onBack).not.toHaveBeenCalled();
    expect(content().style.translate).toBe("");
  });

  it("leaves a touch that starts further in to what is under it", () => {
    render();
    const move = swipe(EDGE_BACK_THRESHOLD_PX + 10, { from: 120 });

    expect(move.defaultPrevented).toBe(false);
    expect(onBack).not.toHaveBeenCalled();
    expect(content().style.translate).toBe("");
  });

  it("leaves a mostly vertical move to the scroll", () => {
    render();
    const move = swipe(EDGE_BACK_THRESHOLD_PX + 10, { dy: 200 });

    expect(move.defaultPrevented).toBe(false);
    expect(onBack).not.toHaveBeenCalled();
    expect(content().style.translate).toBe("");
  });

  it("does nothing with nowhere to go back to", () => {
    backable = false;
    render();
    const move = swipe(EDGE_BACK_THRESHOLD_PX + 10);

    expect(move.defaultPrevented).toBe(false);
    expect(onBack).not.toHaveBeenCalled();
    expect(content().style.translate).toBe("");
  });

  it("does nothing while turned off, and then leaves the edge to swipe to reply", () => {
    render(false);
    swipe(EDGE_BACK_THRESHOLD_PX + 10);

    expect(onBack).not.toHaveBeenCalled();
    expect(startsAtBackEdge(EDGE_BACK_ZONE_PX - 4)).toBe(false);
  });

  it("claims the edge from swipe to reply while on", () => {
    render();
    expect(startsAtBackEdge(EDGE_BACK_ZONE_PX - 4)).toBe(true);
    expect(startsAtBackEdge(EDGE_BACK_ZONE_PX + 1)).toBe(false);
  });

  it("moves an open dialog rather than the content", () => {
    render();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    showing(dialog);
    document.body.appendChild(dialog);

    swipe(EDGE_BACK_THRESHOLD_PX - 10, { end: false });
    expect(dialog.style.translate).toBe(`${EDGE_BACK_THRESHOLD_PX - 10}px 0`);
    expect(content().style.translate).toBe("");
    touch("touchend");

    dialog.remove();
  });

  it("goes back without moving anything with Reduce motion", () => {
    document.documentElement.dataset.reducedMotion = "";
    render();
    swipe(EDGE_BACK_THRESHOLD_PX + 10, { end: false });
    expect(content().style.translate).toBe("");

    touch("touchend");
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe("goBack", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("closes the open dialog first, with Escape", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    showing(dialog);
    document.body.appendChild(dialog);
    const keys: string[] = [];
    document.addEventListener("keydown", (e) => keys.push(e.key), { once: true });

    expect(canGoBack()).toBe(true);
    expect(goBack()).toBe(true);
    expect(keys).toEqual(["Escape"]);
  });

  it("then what registered for the app's back button, such as the thread panel", () => {
    const close = jest.fn();
    const unregister = onShellBack(close);
    const button = document.createElement("button");
    button.setAttribute("data-phone-back", "");
    showing(button);
    const clicked = jest.fn();
    button.addEventListener("click", clicked);
    document.body.appendChild(button);

    expect(goBack()).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
    expect(clicked).not.toHaveBeenCalled();
    unregister();
  });

  it("then presses the innermost back control on screen", () => {
    const make = (label: string, shown: boolean) => {
      const button = document.createElement("button");
      button.setAttribute("data-phone-back", "");
      button.textContent = label;
      if (shown) showing(button);
      document.body.appendChild(button);
      return button;
    };
    const clicks: string[] = [];
    const channel = make("channel", true);
    const doc = make("All docs", true);
    const hidden = make("hidden", false);
    for (const button of [channel, doc, hidden]) {
      button.addEventListener("click", () => clicks.push(button.textContent!));
    }

    expect(canGoBack()).toBe(true);
    expect(goBack()).toBe(true);
    expect(clicks).toEqual(["All docs"]);
  });

  it("is false with nothing to go back from", () => {
    const hidden = document.createElement("button");
    hidden.setAttribute("data-phone-back", "");
    document.body.appendChild(hidden);

    expect(canGoBack()).toBe(false);
    expect(goBack()).toBe(false);
  });
});
