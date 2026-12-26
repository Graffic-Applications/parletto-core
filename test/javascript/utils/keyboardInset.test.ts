/**
 * iOS Safari only shrinks the visual viewport for the keyboard: the gap goes
 * into --keyboard-inset, and the pan to the focused field is undone. Where
 * the window itself shrinks (Android, the apps) the inset stays unset.
 */
import {
  KEYBOARD_INSET_PROPERTY,
  installKeyboardInset,
  keyboardInset,
} from "../../../app/javascript/react/lib/utils/keyboardInset";

class FakeViewport extends EventTarget {
  height = 800;
  scale = 1;
  offsetTop = 0;
}

describe("keyboardInset", () => {
  it("is the keyboard's height at scale 1", () => {
    expect(keyboardInset(800, { height: 460, scale: 1 })).toBe(340);
  });

  it("ignores pinch zoom, browser chrome and a resized window", () => {
    expect(keyboardInset(800, { height: 400, scale: 2 })).toBe(0);
    expect(keyboardInset(800, { height: 750, scale: 1 })).toBe(0);
    expect(keyboardInset(460, { height: 460, scale: 1 })).toBe(0);
  });
});

describe("installKeyboardInset", () => {
  let viewport: FakeViewport;
  let uninstall: () => void;
  const inset = () =>
    document.documentElement.style.getPropertyValue(KEYBOARD_INSET_PROPERTY);

  beforeEach(() => {
    viewport = new FakeViewport();
    Object.defineProperty(window, "visualViewport", {
      value: viewport,
      configurable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: 800,
      configurable: true,
    });
    window.scrollTo = jest.fn();
    uninstall = installKeyboardInset();
  });

  afterEach(() => {
    uninstall();
    Object.defineProperty(window, "visualViewport", {
      value: undefined,
      configurable: true,
    });
  });

  it("sets the inset while the keyboard is up and clears it after", () => {
    expect(inset()).toBe("");

    viewport.height = 460;
    viewport.dispatchEvent(new Event("resize"));
    expect(inset()).toBe("340px");

    viewport.height = 800;
    viewport.dispatchEvent(new Event("resize"));
    expect(inset()).toBe("");
  });

  it("undoes the pan to the focused field", () => {
    viewport.height = 460;
    viewport.offsetTop = 120;
    viewport.dispatchEvent(new Event("scroll"));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("leaves scrolling alone without a keyboard", () => {
    viewport.offsetTop = 120;
    viewport.dispatchEvent(new Event("scroll"));
    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});
