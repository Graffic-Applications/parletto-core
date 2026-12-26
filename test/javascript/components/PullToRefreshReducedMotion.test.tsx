/**
 * PCORE-741: with reduced motion the list stays still under a pull and only
 * the pill shows. Either the device's prefers-reduced-motion or the Reduce
 * motion choice in Settings → Appearance (PCORE-728) turns it on.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  PULL_TO_REFRESH_QUERY,
  PullToRefresh,
} from "../../../app/javascript/react/components/ui/PullToRefresh";
import { PULL_THRESHOLD_PX } from "../../../app/javascript/react/lib/hooks/usePullToRefresh";
import {
  REDUCED_MOTION_QUERY,
  REDUCED_MOTION_STORAGE_KEY,
} from "../../../app/javascript/react/lib/utils/reducedMotion";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// A phone, with the device reducing motion or not
function fakeMedia(deviceReduces: boolean) {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches:
      query === PULL_TO_REFRESH_QUERY ||
      (query === REDUCED_MOTION_QUERY && deviceReduces),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));
}

// jsdom has no Touch; an event with the touches the hook reads
const touch = (
  target: Element,
  type: "touchstart" | "touchmove",
  y: number
) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", {
    value: [{ clientX: 100, clientY: y }],
  });
  act(() => {
    target.dispatchEvent(event);
  });
};

describe("PullToRefresh and reduced motion", () => {
  const originalMatchMedia = window.matchMedia;
  let container: HTMLDivElement;
  let root: Root;

  const render = () =>
    act(() => {
      root.render(
        <PullToRefresh onRefresh={() => new Promise(() => {})} contentClassName="list">
          <p>Channels</p>
        </PullToRefresh>
      );
    });

  const scroller = () =>
    container.querySelector("[data-pull-to-refresh]") as HTMLDivElement;
  const list = () => container.querySelector(".list") as HTMLDivElement;

  // Holds the finger past the threshold, not yet let go
  const pullAndHold = () => {
    touch(scroller(), "touchstart", 100);
    touch(scroller(), "touchmove", 110);
    touch(scroller(), "touchmove", 100 + PULL_THRESHOLD_PX * 2 + 20);
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.localStorage.removeItem(REDUCED_MOTION_STORAGE_KEY);
    document.documentElement.removeAttribute("data-reduced-motion");
    window.matchMedia = originalMatchMedia;
  });

  it("moves the list with the finger when nothing reduces motion", () => {
    fakeMedia(false);
    render();
    pullAndHold();

    expect(scroller().dataset.pullToRefresh).toBe("ready");
    expect(list().style.transform).toMatch(/^translateY\(\d+px\)$/);
  });

  it("keeps the list still with Reduce motion on in Settings and the device not reducing", () => {
    fakeMedia(false);
    window.localStorage.setItem(REDUCED_MOTION_STORAGE_KEY, "on");
    render();
    pullAndHold();

    expect(scroller().dataset.pullToRefresh).toBe("ready");
    expect(list().style.transform).toBe("");
    expect(container.textContent).toContain("Release to refresh");
  });

  it("keeps the list still when the device reduces motion", () => {
    fakeMedia(true);
    render();
    pullAndHold();

    expect(scroller().dataset.pullToRefresh).toBe("ready");
    expect(list().style.transform).toBe("");
    expect(container.textContent).toContain("Release to refresh");
  });
});
