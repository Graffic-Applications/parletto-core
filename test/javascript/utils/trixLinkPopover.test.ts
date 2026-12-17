/**
 * PCORE-680: on a phone the keyboard opens after the link popover does (its
 * input takes focus), the viewport shrinks and the composer moves up. The
 * popover follows the toolbar button so it stays above the composer.
 */
import { showLinkPopover } from "../../../app/javascript/react/lib/utils/trixLinkPopover";

const POPOVER = { width: 300, height: 200 };

function rect(top: number, left: number, width: number, height: number) {
  return {
    top,
    left,
    width,
    height,
    bottom: top + height,
    right: left + width,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

describe("showLinkPopover", () => {
  let buttonTop: number;
  let editor: HTMLElement;
  let button: HTMLElement;
  let toolbar: HTMLElement;
  let rafSpy: jest.SpyInstance;
  let rectSpy: jest.SpyInstance;

  const popover = () =>
    document.querySelector<HTMLElement>("[data-trix-link-popover]");

  const resizeTo = (height: number, newButtonTop: number) => {
    buttonTop = newButtonTop;
    Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
    window.dispatchEvent(new Event("resize"));
  };

  beforeEach(() => {
    jest.useFakeTimers();
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    buttonTop = 700;

    editor = document.createElement("trix-editor");
    (editor as unknown as { editor: unknown }).editor = {
      getSelectedRange: () => [0, 0],
      getDocument: () => ({ toString: () => "\n" }),
    };
    toolbar = document.createElement("trix-toolbar");
    button = document.createElement("button");
    toolbar.appendChild(button);
    document.body.append(toolbar, editor);

    rafSpy = jest
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback) => {
        callback(0);
        return 0;
      });
    rectSpy = jest
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this === button) return rect(buttonTop, 60, 44, 44);
        if (this.hasAttribute("data-trix-link-popover")) {
          return rect(0, 0, POPOVER.width, POPOVER.height);
        }
        return rect(0, 0, 0, 0);
      });
  });

  afterEach(() => {
    document.querySelector<HTMLButtonElement>("[data-trix-link-popover] button:last-child")?.click();
    document.body.innerHTML = "";
    rafSpy.mockRestore();
    rectSpy.mockRestore();
    jest.useRealTimers();
  });

  it("opens above the toolbar button", () => {
    showLinkPopover(editor, button, toolbar, { href: null, selectedText: "" });

    expect(popover()!.style.top).toBe(`${700 - POPOVER.height - 8}px`);
    expect(popover()!.style.left).toBe("60px");
  });

  it("moves up with the composer when the keyboard shrinks the viewport", () => {
    showLinkPopover(editor, button, toolbar, { href: null, selectedText: "" });
    expect(popover()!.style.top).toBe("492px");

    // Keyboard opens: viewport 844 -> 450, the composer moves up with it
    resizeTo(450, 330);

    const top = parseFloat(popover()!.style.top);
    expect(top).toBe(330 - POPOVER.height - 8);
    expect(top + POPOVER.height).toBeLessThanOrEqual(330);
    expect(top).toBeGreaterThanOrEqual(8);
  });

  it("keeps inside the visual viewport when it is smaller than the layout viewport", () => {
    // Safari: the keyboard shrinks the visual viewport only; the button is
    // still at its layout position, now below the visible area
    const viewport = Object.assign(new EventTarget(), {
      offsetTop: 0,
      offsetLeft: 0,
      height: 844,
      width: 390,
    });
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    try {
      showLinkPopover(editor, button, toolbar, { href: null, selectedText: "" });
      viewport.height = 450;
      viewport.dispatchEvent(new Event("resize"));

      const top = parseFloat(popover()!.style.top);
      expect(top + POPOVER.height).toBeLessThanOrEqual(450 - 8);
    } finally {
      Object.defineProperty(window, "visualViewport", { configurable: true, value: undefined });
    }
  });

  it("stops following the viewport once closed", () => {
    showLinkPopover(editor, button, toolbar, { href: null, selectedText: "" });
    const opened = popover()!;
    opened.querySelector<HTMLButtonElement>("button:last-child")!.click();
    expect(popover()).toBeNull();

    const removeSpy = jest.spyOn(window, "removeEventListener");
    showLinkPopover(editor, button, toolbar, { href: null, selectedText: "" });
    popover()!.querySelector<HTMLButtonElement>("button:last-child")!.click();
    expect(removeSpy).toHaveBeenCalledWith("resize", expect.any(Function));
    removeSpy.mockRestore();
  });
});
