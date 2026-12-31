/**
 * Switching back to a channel puts you where you left it (PCORE-923): the
 * list's view (the message at its top and how far it was from the top) is
 * kept per channel as you scroll, and put back on the next open unless a
 * message link, unread messages or a view at the bottom say otherwise.
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  applyChannelView,
  captureChannelView,
  clearChannelViews,
  forgetChannelView,
  saveChannelView,
  useChannelViewMemory,
  viewToRestore,
} from "../../../app/javascript/react/lib/hooks/useChannelViewMemory";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROW_PX = 100;
const VIEW_PX = 300;

// jsdom lays nothing out: rows ROW_PX tall, stacked in a VIEW_PX tall list
// whose top is at 0
const layOut = (list: HTMLElement) => {
  const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-message-id]"));
  Object.defineProperty(list, "scrollHeight", {
    configurable: true,
    value: rows.length * ROW_PX,
  });
  Object.defineProperty(list, "clientHeight", { configurable: true, value: VIEW_PX });
  list.getBoundingClientRect = () => ({ top: 0, bottom: VIEW_PX }) as DOMRect;
  rows.forEach((row, i) => {
    row.getBoundingClientRect = () => {
      const top = i * ROW_PX - list.scrollTop;
      return { top, bottom: top + ROW_PX } as DOMRect;
    };
  });
};

const List = ({
  channelId,
  ids,
  active = true,
  hasNewer = false,
}: {
  channelId: number;
  ids: number[];
  active?: boolean;
  hasNewer?: boolean;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  useChannelViewMemory(ref, channelId, { active, hasNewer });
  return (
    <div
      ref={(el) => {
        ref.current = el;
        if (el) layOut(el);
      }}
      data-list
    >
      {ids.map((id) => (
        <div key={id} data-message-id={id} />
      ))}
    </div>
  );
};

const ids = Array.from({ length: 30 }, (_, i) => i + 1);

describe("useChannelViewMemory", () => {
  let container: HTMLDivElement;
  let root: Root;
  const list = () => container.querySelector<HTMLElement>("[data-list]")!;
  const scrollTo = (top: number) =>
    act(() => {
      list().scrollTop = top;
      list().dispatchEvent(new Event("scroll"));
    });

  beforeEach(() => {
    clearChannelViews();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("keeps the view as you scroll and restores it after the list is gone", () => {
    act(() => root.render(<List channelId={1} ids={ids} />));
    // 3 rows and a half down: row 4 is cut off by 50 px
    scrollTo(350);
    act(() => root.unmount());

    const view = viewToRestore(1, {});
    expect(view).toEqual({ anchorId: 4, offset: -50, atBottom: false });

    root = createRoot(container);
    act(() => root.render(<List channelId={1} ids={ids} active={false} />));
    list().scrollTop = 0;
    expect(applyChannelView(list(), view!)).toBe(true);
    expect(list().scrollTop).toBe(350);
  });

  it("opens a channel left at the bottom as usual", () => {
    act(() => root.render(<List channelId={1} ids={ids} />));
    scrollTo(350);
    scrollTo(ids.length * ROW_PX - VIEW_PX - 50);

    expect(viewToRestore(1, {})).toBeNull();
  });

  it("does not count the bottom of an older page as the bottom", () => {
    act(() => root.render(<List channelId={1} ids={ids} hasNewer />));
    scrollTo(ids.length * ROW_PX - VIEW_PX);

    expect(viewToRestore(1, {})?.atBottom).toBe(false);
  });

  it("opens a channel with unread messages at the unread line", () => {
    saveChannelView(1, { anchorId: 4, offset: 0, atBottom: false });

    expect(viewToRestore(1, { unreadCount: 2 })).toBeNull();
    // Still there for when it is read
    expect(viewToRestore(1, { unreadCount: 0 })).not.toBeNull();
  });

  it("lets a message link win and forget the view", () => {
    saveChannelView(1, { anchorId: 4, offset: 0, atBottom: false });

    expect(viewToRestore(1, { linkedMessageId: 20 })).toBeNull();
    expect(viewToRestore(1, {})).toBeNull();
  });

  it("opens a channel not seen this session as usual", () => {
    saveChannelView(1, { anchorId: 4, offset: 0, atBottom: false });

    expect(viewToRestore(2, {})).toBeNull();
    forgetChannelView(1);
    expect(viewToRestore(1, {})).toBeNull();
  });

  it("keeps nothing while inactive, so another channel's rows aren't saved", () => {
    act(() => root.render(<List channelId={1} ids={ids} active={false} />));
    scrollTo(350);

    expect(viewToRestore(1, {})).toBeNull();
  });

  it("finds no anchor in an empty list, and misses a deleted one", () => {
    const empty = document.createElement("div");
    expect(captureChannelView(empty, false)).toBeNull();

    act(() => root.render(<List channelId={1} ids={ids} active={false} />));
    expect(applyChannelView(list(), { anchorId: 99, offset: 0, atBottom: false })).toBe(
      false,
    );
  });
});
