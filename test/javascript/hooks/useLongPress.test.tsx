/**
 * After a long press opens the message bottom sheet, lifting the
 * finger must not produce a click that dismisses the sheet straight away.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  CLICK_SUPPRESS_MS,
  useLongPress,
} from "../../../app/javascript/react/lib/hooks/useLongPress";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DELAY = 500;

function touchEvent(type: string, x = 10, y = 10) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const point = [{ clientX: x, clientY: y }];
  Object.defineProperty(event, "touches", {
    value: type === "touchend" || type === "touchcancel" ? [] : point,
  });
  Object.defineProperty(event, "changedTouches", { value: point });
  return event;
}

function contextMenuEvent() {
  return new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
}

describe("useLongPress", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onLongPress: jest.Mock;
  let onClick: jest.Mock;
  let shouldStart: jest.Mock | undefined;
  let target: HTMLElement;

  const Harness = () => {
    const handlers = useLongPress({ onLongPress, onClick, delay: DELAY, shouldStart });
    return <div data-testid="row" {...handlers} />;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    onLongPress = jest.fn();
    onClick = jest.fn();
    shouldStart = undefined;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Harness />));
    target = container.querySelector('[data-testid="row"]') as HTMLElement;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  const longPress = () => {
    act(() => {
      target.dispatchEvent(touchEvent("touchstart"));
    });
    act(() => {
      jest.advanceTimersByTime(DELAY);
    });
  };

  it("default-prevents the touchend that follows a fired long press", () => {
    longPress();
    expect(onLongPress).toHaveBeenCalledTimes(1);

    const end = touchEvent("touchend");
    act(() => {
      target.dispatchEvent(end);
    });

    expect(end.defaultPrevented).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("leaves a short tap's touchend alone", () => {
    act(() => {
      target.dispatchEvent(touchEvent("touchstart"));
    });
    act(() => {
      jest.advanceTimersByTime(DELAY - 100);
    });

    const end = touchEvent("touchend");
    act(() => {
      target.dispatchEvent(end);
    });

    expect(end.defaultPrevented).toBe(false);
    expect(onLongPress).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("swallows the next click after a long press", () => {
    const elsewhere = document.createElement("button");
    const elsewhereClick = jest.fn();
    elsewhere.addEventListener("click", elsewhereClick);
    document.body.appendChild(elsewhere);

    longPress();
    act(() => {
      target.dispatchEvent(touchEvent("touchend"));
    });

    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    elsewhere.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(elsewhereClick).not.toHaveBeenCalled();

    // Only one click is swallowed
    elsewhere.click();
    expect(elsewhereClick).toHaveBeenCalledTimes(1);
    elsewhere.remove();
  });

  it("stops swallowing clicks after a timeout or the next touch", () => {
    const clicked = jest.fn();
    document.body.addEventListener("click", clicked);

    longPress();
    act(() => {
      target.dispatchEvent(touchEvent("touchend"));
    });
    act(() => {
      jest.advanceTimersByTime(CLICK_SUPPRESS_MS);
    });
    document.body.click();
    expect(clicked).toHaveBeenCalledTimes(1);

    longPress();
    act(() => {
      target.dispatchEvent(touchEvent("touchend"));
    });
    // A new tap (e.g. on "Reply in thread") gets its click through
    document.body.dispatchEvent(touchEvent("touchstart"));
    document.body.click();
    expect(clicked).toHaveBeenCalledTimes(2);

    document.body.removeEventListener("click", clicked);
  });

  it("default-prevents contextmenu during a touch press", () => {
    act(() => {
      target.dispatchEvent(touchEvent("touchstart"));
    });
    const duringPress = contextMenuEvent();
    target.dispatchEvent(duringPress);
    expect(duringPress.defaultPrevented).toBe(true);

    act(() => {
      jest.advanceTimersByTime(DELAY);
    });
    const afterFire = contextMenuEvent();
    target.dispatchEvent(afterFire);
    expect(afterFire.defaultPrevented).toBe(true);
  });

  it("leaves contextmenu alone without a touch press (desktop right-click)", () => {
    const event = contextMenuEvent();
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);

    longPress();
    act(() => {
      target.dispatchEvent(touchEvent("touchend"));
    });
    const afterTouch = contextMenuEvent();
    target.dispatchEvent(afterTouch);
    expect(afterTouch.defaultPrevented).toBe(false);
  });

  it("cancels the press when anything scrolls while the finger is down", () => {
    act(() => {
      target.dispatchEvent(touchEvent("touchstart"));
    });
    act(() => {
      document.body.dispatchEvent(new Event("scroll"));
      jest.advanceTimersByTime(DELAY);
    });
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("ignores scrolls after the press is over", () => {
    longPress();
    expect(onLongPress).toHaveBeenCalledTimes(1);
    act(() => {
      target.dispatchEvent(touchEvent("touchend"));
      document.body.dispatchEvent(new Event("scroll"));
    });
    longPress();
    expect(onLongPress).toHaveBeenCalledTimes(2);
  });

  describe("with shouldStart", () => {
    const remount = () => {
      act(() => root.render(<Harness key={Math.random()} />));
      target = container.querySelector('[data-testid="row"]') as HTMLElement;
    };

    it("starts no press, and leaves the native context menu, when it says no", () => {
      shouldStart = jest.fn(() => false);
      remount();

      act(() => {
        target.dispatchEvent(touchEvent("touchstart"));
      });
      const menu = contextMenuEvent();
      target.dispatchEvent(menu);
      act(() => {
        jest.advanceTimersByTime(DELAY);
      });

      expect(shouldStart).toHaveBeenCalledTimes(1);
      expect(onLongPress).not.toHaveBeenCalled();
      expect(menu.defaultPrevented).toBe(false);
    });

    it("fires as usual when it says yes", () => {
      shouldStart = jest.fn(() => true);
      remount();

      longPress();
      expect(onLongPress).toHaveBeenCalledTimes(1);
    });
  });
});
