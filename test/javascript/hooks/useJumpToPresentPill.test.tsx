/**
 * The "Jump to present ↓" pill (PCORE-914): up while the newest page isn't
 * loaded or the list is more than two screens above the bottom, never at
 * the bottom or while "New messages ↓" is up; a click loads the newest page
 * when it isn't loaded, and scrolls to the bottom when it is.
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { useJumpToPresentPill } from "../../../app/javascript/react/lib/hooks/useJumpToPresentPill";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Props = {
  hasNewer?: boolean;
  listMounted?: boolean;
  newItemsPillVisible?: boolean;
  loadNewest?: () => void;
};

const List = ({
  hasNewer = false,
  listMounted = true,
  newItemsPillVisible = false,
  loadNewest = () => {},
}: Props) => {
  const ref = useRef<HTMLDivElement>(null);
  const pill = useJumpToPresentPill(ref, {
    hasNewer,
    listMounted,
    newItemsPillVisible,
    loadNewest,
  });
  return (
    <>
      <div ref={ref} data-list />
      {pill.visible && (
        <button type="button" data-pill onClick={pill.jumpToPresent}>
          Jump to present ↓
        </button>
      )}
    </>
  );
};

describe("useJumpToPresentPill", () => {
  let container: HTMLDivElement;
  let root: Root;
  const list = () => container.querySelector<HTMLElement>("[data-list]")!;
  const pillButton = () => container.querySelector<HTMLElement>("[data-pill]");

  // jsdom lays nothing out: a list 3000 px tall in a 300 px view, at the
  // bottom until scrolled
  const layOut = (el: HTMLElement) => {
    Object.defineProperty(el, "scrollHeight", { configurable: true, value: 3000 });
    Object.defineProperty(el, "clientHeight", { configurable: true, value: 300 });
    el.scrollTop = 2700;
  };

  const render = (props: Props = {}) => {
    act(() => root.render(<List {...props} listMounted={false} />));
    layOut(list());
    act(() => root.render(<List {...props} />));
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
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("is hidden at the bottom of the newest messages, as when a channel opens", () => {
    render();
    expect(pillButton()).toBeNull();
  });

  it("shows when the newest page isn't loaded, even at the bottom of what is", () => {
    render({ hasNewer: true });
    expect(pillButton()).not.toBeNull();
  });

  it("shows more than two screens above the bottom and goes nearer", () => {
    render();
    // 2700 - 2000 = 700 px from the bottom: two and a third screens
    scrollTo(2000);
    expect(pillButton()).not.toBeNull();
    // 600 px: two screens exactly
    scrollTo(2100);
    expect(pillButton()).toBeNull();
  });

  it("gives way to the New messages pill", () => {
    render({ hasNewer: true, newItemsPillVisible: true });
    expect(pillButton()).toBeNull();
  });

  it("is hidden while the list isn't mounted (loading)", () => {
    act(() => root.render(<List hasNewer listMounted={false} />));
    expect(pillButton()).toBeNull();
  });

  it("loads the newest page when it isn't loaded", () => {
    const loadNewest = jest.fn();
    render({ hasNewer: true, loadNewest });
    act(() => pillButton()!.click());
    expect(loadNewest).toHaveBeenCalledTimes(1);
  });

  it("scrolls to the bottom when the newest page is loaded, and goes", () => {
    const loadNewest = jest.fn();
    render({ loadNewest });
    scrollTo(0);
    act(() => pillButton()!.click());
    expect(loadNewest).not.toHaveBeenCalled();
    expect(list().scrollTop).toBe(3000);
    expect(pillButton()).toBeNull();
  });
});
