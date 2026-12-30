/**
 * The "↑ N new messages" pill (PCORE-884): up while the unread divider is
 * above the view because you scrolled down past it, gone for good once you
 * are back at it or jump to it, and never at the same time as the
 * "New messages ↓" pill for newer messages arriving below.
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  unreadJumpPillLabel,
  useMessageListPills,
} from "../../../app/javascript/react/lib/hooks/useUnreadJumpPill";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const isNearBottom = (el: HTMLElement) =>
  el.scrollHeight - el.scrollTop - el.clientHeight <= 120;

let pills: ReturnType<typeof useMessageListPills>;

const List = ({ dividerId }: { dividerId: number | null }) => {
  const ref = useRef<HTMLDivElement>(null);
  pills = useMessageListPills(ref, isNearBottom, dividerId, true);
  return (
    <>
      {pills.up.visible && (
        <button type="button" data-up onClick={pills.up.jumpToDivider}>
          ↑
        </button>
      )}
      <div ref={ref} data-list>
        {dividerId !== null && <div data-unread-divider />}
      </div>
      {pills.down.visible && (
        <button type="button" data-down onClick={pills.down.jumpToNewest}>
          ↓
        </button>
      )}
    </>
  );
};

// jsdom lays nothing out: a list 2000 px tall in a 500 px view starting at
// y = 100, with the divider 400 px down the list
const VIEW_TOP = 100;
const VIEW_HEIGHT = 500;
const DIVIDER_AT = 400;

const rect = (top: number, height: number) =>
  ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top }) as DOMRect;

describe("useMessageListPills", () => {
  let container: HTMLDivElement;
  let root: Root;
  const list = () => container.querySelector<HTMLElement>("[data-list]")!;
  const up = () => container.querySelector<HTMLElement>("[data-up]");
  const down = () => container.querySelector<HTMLElement>("[data-down]");

  const layOut = () => {
    const el = list();
    Object.defineProperty(el, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(el, "clientHeight", { configurable: true, value: VIEW_HEIGHT });
    el.getBoundingClientRect = () => rect(VIEW_TOP, VIEW_HEIGHT);
    const divider = el.querySelector<HTMLElement>("[data-unread-divider]");
    if (divider) {
      divider.getBoundingClientRect = () =>
        rect(VIEW_TOP + DIVIDER_AT - el.scrollTop, 20);
    }
  };

  const render = (dividerId: number | null) =>
    act(() => root.render(<List dividerId={dividerId} />));

  const scrollTo = (top: number) =>
    act(() => {
      layOut();
      list().scrollTop = top;
      list().dispatchEvent(new Event("scroll"));
    });

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    render(1);
    // Opened on the divider
    scrollTo(DIVIDER_AT - 8);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("is not up while the list sits on the divider it opened on", () => {
    expect(up()).toBeNull();
  });

  it("shows once you scroll down past the divider and goes for good when you are back at it", () => {
    scrollTo(1500);
    expect(up()).not.toBeNull();

    scrollTo(DIVIDER_AT - 100);
    expect(up()).toBeNull();

    scrollTo(1500);
    expect(up()).toBeNull();
  });

  it("is not up while the divider is below the view (reading older messages)", () => {
    scrollTo(0);
    expect(up()).toBeNull();

    // Down past it, then straight to the top (Home) without stopping on it
    scrollTo(1500);
    expect(up()).not.toBeNull();
    scrollTo(0);
    expect(up()).toBeNull();
  });

  it("jumps to the divider, smoothly, and goes", () => {
    const scrollToSpy = jest.fn();
    list().scrollTo = scrollToSpy as unknown as typeof Element.prototype.scrollTo;
    scrollTo(1500);

    act(() => up()!.click());
    expect(scrollToSpy).toHaveBeenCalledWith({ top: DIVIDER_AT - 8, behavior: "smooth" });
    expect(up()).toBeNull();
    scrollTo(1500);
    expect(up()).toBeNull();
  });

  it("goes when the divider is dropped, and a new one (Mark unread) brings it back in play", () => {
    scrollTo(1500);
    render(null);
    expect(up()).toBeNull();

    render(2);
    scrollTo(1500);
    expect(up()).not.toBeNull();
  });

  it("wins over the down pill while the divider is above; the down pill takes over once it is seen", () => {
    scrollTo(1200);
    expect(up()).not.toBeNull();
    // A newer message from someone else arrives below while scrolled up
    act(() => pills.down.show());
    expect(up()).not.toBeNull();
    expect(down()).toBeNull();

    // Back at the divider: the up pill goes, the down pill shows
    scrollTo(DIVIDER_AT - 100);
    expect(up()).toBeNull();
    expect(down()).not.toBeNull();
  });

  it("messages arriving below while scrolled up, with the divider seen, show the down pill only", () => {
    scrollTo(DIVIDER_AT - 100);
    act(() => pills.down.show());
    expect(down()).not.toBeNull();
    expect(up()).toBeNull();
  });
});

describe("unreadJumpPillLabel", () => {
  it("counts the new messages, capped at 99+, or says just New messages", () => {
    expect(unreadJumpPillLabel(1)).toBe("1 new message");
    expect(unreadJumpPillLabel(3)).toBe("3 new messages");
    expect(unreadJumpPillLabel(99)).toBe("99 new messages");
    expect(unreadJumpPillLabel(100)).toBe("99+ new messages");
    expect(unreadJumpPillLabel(null)).toBe("New messages");
  });
});
