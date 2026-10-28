/**
 * PCORE-197: ArrowUp in an empty composer edits your most recent message;
 * with anything in the editor Trix keeps the key.
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { useEditLastOnArrowUp } from "../../../app/javascript/react/lib/hooks/useEditLastOnArrowUp";
import {
  canEditMessage,
  findLastEditableMessage,
} from "../../../app/javascript/react/lib/utils/editLastMessage";
import type { Message } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = 1;

const message = (id: number, overrides: Partial<Message> = {}): Message =>
  ({ id, user_id: ME, content: `m${id}`, ...overrides }) as Message;

let onEditLast: jest.Mock<boolean, []>;
let text: string;
let attachments: unknown[];

const Harness = () => {
  const formRef = useRef<HTMLFormElement>(null);
  useEditLastOnArrowUp(formRef, () => onEditLast());
  return (
    <form ref={formRef}>
      <trix-editor />
    </form>
  );
};

describe("useEditLastOnArrowUp", () => {
  let container: HTMLDivElement;
  let root: Root;
  let editor: HTMLElement;

  beforeEach(() => {
    onEditLast = jest.fn(() => true);
    text = "\n";
    attachments = [];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Harness />));
    editor = container.querySelector("trix-editor") as HTMLElement;
    Object.assign(editor, {
      editor: {
        getDocument: () => ({
          toString: () => text,
          getAttachments: () => attachments,
        }),
      },
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    editor.dispatchEvent(event);
    return event;
  };

  it("opens the edit for ArrowUp in an empty editor and keeps the key from Trix", () => {
    const event = press("ArrowUp");
    expect(onEditLast).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves ArrowUp to Trix when the editor has text", () => {
    text = "hello\n";
    const event = press("ArrowUp");
    expect(onEditLast).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("counts a restored draft as content", () => {
    // useDraft loads the saved draft into the editor document
    text = "draft from last time\n";
    press("ArrowUp");
    expect(onEditLast).not.toHaveBeenCalled();
  });

  it("leaves ArrowUp to Trix when the editor only holds an attachment", () => {
    text = "￼\n";
    attachments = [{}];
    press("ArrowUp");
    expect(onEditLast).not.toHaveBeenCalled();
  });

  it("does nothing and keeps the default when you have no editable message", () => {
    onEditLast.mockReturnValue(false);
    const event = press("ArrowUp");
    expect(onEditLast).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(false);
  });

  it("ignores other keys and modified ArrowUp", () => {
    press("ArrowDown");
    press("ArrowUp", { shiftKey: true });
    press("ArrowUp", { metaKey: true });
    press("ArrowUp", { altKey: true });
    press("ArrowUp", { ctrlKey: true });
    expect(onEditLast).not.toHaveBeenCalled();
  });

  it("ignores ArrowUp while the mention list is open", () => {
    editor.setAttribute("data-autocomplete-active", "");
    press("ArrowUp");
    expect(onEditLast).not.toHaveBeenCalled();
  });
});

describe("findLastEditableMessage", () => {
  it("picks your newest message", () => {
    const messages = [message(1), message(2), message(3, { user_id: 2 })];
    expect(findLastEditableMessage(messages, ME)?.id).toBe(2);
  });

  it("skips deleted messages and polls, like the options sheet", () => {
    const messages = [
      message(1),
      message(2, { poll: {} as Message["poll"] }),
      message(3, { deleted: true }),
    ];
    expect(findLastEditableMessage(messages, ME)?.id).toBe(1);
    expect(canEditMessage(messages[1], ME)).toBe(false);
  });

  it("finds nothing without an own message or a signed-in user", () => {
    expect(findLastEditableMessage([message(1, { user_id: 2 })], ME)).toBeUndefined();
    expect(findLastEditableMessage([message(1)], undefined)).toBeUndefined();
    expect(findLastEditableMessage([], ME)).toBeUndefined();
  });
});
