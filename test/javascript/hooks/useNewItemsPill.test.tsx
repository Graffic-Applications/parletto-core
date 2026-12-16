/**
 * The "New replies" pill: up when new items arrive while the list is
 * scrolled up, never while it is near the bottom; it goes once you scroll
 * back down or jump to the newest.
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { useNewItemsPill } from "../../../app/javascript/react/lib/hooks/useNewItemsPill";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NEAR_PX = 120;
const isNearBottom = (el: HTMLElement) =>
  el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_PX;

let pill: ReturnType<typeof useNewItemsPill>;

const List = () => {
  const ref = useRef<HTMLDivElement>(null);
  pill = useNewItemsPill(ref, isNearBottom);
  return (
    <div ref={ref} data-list>
      {pill.visible && (
        <button type="button" data-pill onClick={pill.jumpToNewest}>
          New replies ↓
        </button>
      )}
    </div>
  );
};

describe("useNewItemsPill", () => {
  let container: HTMLDivElement;
  let root: Root;
  const list = () => container.querySelector<HTMLElement>("[data-list]")!;
  const pillButton = () => container.querySelector<HTMLElement>("[data-pill]");

  // jsdom lays nothing out: a list 1000 px tall in a 300 px view
  const layOut = (el: HTMLElement) => {
    Object.defineProperty(el, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(el, "clientHeight", { configurable: true, value: 300 });
  };

  const scrollTo = (top: number) =>
    act(() => {
      list().scrollTop = top;
      list().dispatchEvent(new Event("scroll"));
    });

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<List />));
    layOut(list());
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows while scrolled up and goes once you scroll near the bottom", () => {
    list().scrollTop = 0;
    act(() => pill.show());
    expect(pillButton()).not.toBeNull();

    // Still reading older items
    scrollTo(400);
    expect(pillButton()).not.toBeNull();

    // Within 120 px of the end
    scrollTo(600);
    expect(pillButton()).toBeNull();
  });

  it("never shows near the bottom: the list follows the new items there", () => {
    list().scrollTop = 700;
    act(() => pill.show());
    expect(pillButton()).toBeNull();
  });

  it("jumps smoothly to the newest item and goes", () => {
    const scrollToSpy = jest.fn();
    list().scrollTo = scrollToSpy as unknown as typeof Element.prototype.scrollTo;
    list().scrollTop = 0;
    act(() => pill.show());

    act(() => pillButton()!.click());
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 1000, behavior: "smooth" });
    expect(pillButton()).toBeNull();
  });

  it("hide() takes it down, as when another thread opens", () => {
    list().scrollTop = 0;
    act(() => pill.show());
    act(() => pill.hide());
    expect(pillButton()).toBeNull();
  });
});
