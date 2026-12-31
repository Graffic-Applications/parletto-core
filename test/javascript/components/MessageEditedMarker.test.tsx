/**
 * "(edited)" tells when the message was last edited, as in Slack (PCORE-932):
 * on hover, on keyboard focus and on a phone tap, in the time link's format,
 * after the time and on a grouped message's own line.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import { TOOLTIP_DELAY } from "../../../app/javascript/react/components/ui/Tooltip";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: () => null,
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => null,
}));

// Local times, so the weekday holds in any timezone: a Tuesday
const createdAt = new Date(2025, 11, 30, 15, 42).toISOString();
const editedAt = new Date(2025, 11, 30, 16, 12).toISOString();
const EDITED = "Edited Tuesday, December 30, 2025 at 4:12 PM";

const message = (extra: Partial<MessageType> = {}): MessageType =>
  ({
    id: 12,
    kind: "message",
    content: "<div>Hello</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: createdAt,
    updated_at: editedAt,
    edited: true,
    edited_at: editedAt,
    user: { id: 2, name: "Bea", photo_url: null },
    reactions: [],
    ...extra,
  }) as unknown as MessageType;

describe("the (edited) marker", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) =>
    act(() => {
      root.render(<MemoryRouter>{element}</MemoryRouter>);
    });

  const marker = () => container.querySelector<HTMLButtonElement>("[data-edited-marker]")!;
  const tooltip = () => document.querySelector("[role='tooltip']");

  const fire = (element: Element, event: Event) =>
    act(() => {
      element.dispatchEvent(event);
    });
  const pointerDown = (element: Element, pointerType: string) => {
    const event = new MouseEvent("pointerdown", { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    fire(element, event);
  };
  const tap = (element: Element) => {
    pointerDown(element, "touch");
    fire(element, new MouseEvent("click", { bubbles: true }));
  };

  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  it("shows when the message was last edited after a short hover", () => {
    render(<Message message={message()} />);

    expect(marker().closest("[data-message-time]")).not.toBeNull();
    expect(marker().textContent).toBe("(edited)");
    expect(marker().getAttribute("aria-label")).toBe(EDITED);
    expect(marker().title).toBe("");

    fire(marker(), new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body }));
    act(() => jest.advanceTimersByTime(TOOLTIP_DELAY - 50));
    expect(tooltip()).toBeNull();
    act(() => jest.advanceTimersByTime(50));
    expect(tooltip()?.textContent).toBe(EDITED);

    fire(marker(), new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body }));
    expect(tooltip()).toBeNull();
  });

  it("shows it right away on keyboard focus", () => {
    render(<Message message={message()} />);

    act(() => marker().focus());
    expect(tooltip()?.textContent).toBe(EDITED);

    act(() => marker().blur());
    expect(tooltip()).toBeNull();
  });

  it("shows it on a tap, and hides it on a second tap or a tap elsewhere", () => {
    render(<Message message={message()} />);

    tap(marker());
    expect(tooltip()?.textContent).toBe(EDITED);
    tap(marker());
    expect(tooltip()).toBeNull();

    tap(marker());
    expect(tooltip()).not.toBeNull();
    pointerDown(document.body, "touch");
    expect(tooltip()).toBeNull();
  });

  it("hides on a mouse click, as other tooltips", () => {
    render(<Message message={message()} />);

    fire(marker(), new MouseEvent("mouseover", { bubbles: true, relatedTarget: document.body }));
    act(() => jest.advanceTimersByTime(TOOLTIP_DELAY));
    pointerDown(marker(), "mouse");
    fire(marker(), new MouseEvent("click", { bubbles: true }));
    expect(tooltip()).toBeNull();
  });

  it("tells the time on a grouped message's marker too", () => {
    render(<Message message={message({ id: 13 })} isContinuation />);

    expect(marker().closest("[data-message-time]")).toBeNull();
    tap(marker());
    expect(tooltip()?.textContent).toBe(EDITED);
  });

  it("says just Edited when the time isn't known", () => {
    render(<Message message={message({ edited_at: undefined })} />);

    tap(marker());
    expect(tooltip()?.textContent).toBe("Edited");
  });

  it("isn't there on a message never edited", () => {
    render(<Message message={message({ edited: false, edited_at: undefined })} />);

    expect(marker()).toBeNull();
  });
});
