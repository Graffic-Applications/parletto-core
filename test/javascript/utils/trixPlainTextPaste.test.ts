/**
 * PCORE-952: Ctrl/Cmd+Shift+V pastes the clipboard's text only, as Slack's
 * "paste and match style"; Cmd/Ctrl+V and file pastes are left to the others.
 */
jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

import { toast } from "sonner";
import { attachPlainTextPasteListener } from "../../../app/javascript/react/lib/utils/trixPlainTextPaste";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

const RICH = {
  "text/html": '<b>Bold</b> and <a href="https://example.com">a link</a>',
  "text/plain": "Bold and a link\r\nsecond line",
};

/** A DataTransfer stand-in: jsdom has none. */
function transfer(data: Record<string, string>, files: File[] = []) {
  const types = Object.keys(data);
  if (files.length) types.push("Files");
  return {
    types,
    files,
    items: files.map((file) => ({ kind: "file", getAsFile: () => file })),
    getData: (type: string) => data[type] || "",
  } as unknown as DataTransfer;
}

function paste(value: DataTransfer) {
  const event = new Event("paste", { cancelable: true });
  Object.defineProperty(event, "clipboardData", { value });
  return event;
}

const keydown = (init: KeyboardEventInit) =>
  new KeyboardEvent("keydown", { code: "KeyV", key: "V", cancelable: true, ...init });

let element: TrixEditorElement;
let inserted: string[];
let laterListener: jest.Mock;
let detach: () => void;

beforeEach(() => {
  inserted = [];
  element = document.createElement("trix-editor") as TrixEditorElement;
  Object.assign(element, {
    editor: {
      insertString: (text: string) => inserted.push(text),
      recordUndoEntry: jest.fn(),
    },
  });
  document.body.appendChild(element);
  detach = attachPlainTextPasteListener(element);
  // Trix's own paste, and the toolbar's
  laterListener = jest.fn();
  element.addEventListener("paste", laterListener, true);
});

afterEach(() => {
  detach();
  element.remove();
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  jest.clearAllMocks();
});

describe("attachPlainTextPasteListener", () => {
  test("Ctrl+Shift+V inserts the text only, line breaks kept", () => {
    element.dispatchEvent(keydown({ ctrlKey: true, shiftKey: true }));
    const event = paste(transfer(RICH));
    element.dispatchEvent(event);

    expect(inserted).toEqual(["Bold and a link\nsecond line"]);
    expect(event.defaultPrevented).toBe(true);
    expect(laterListener).not.toHaveBeenCalled();
    expect(element.editor?.recordUndoEntry).toHaveBeenCalledWith("Paste");
  });

  test("a paste without Shift is left alone, with its formatting", () => {
    element.dispatchEvent(keydown({ ctrlKey: true }));
    const event = paste(transfer(RICH));
    element.dispatchEvent(event);

    expect(inserted).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    expect(laterListener).toHaveBeenCalled();
  });

  test("the keyup ends it, so a later paste keeps its formatting", () => {
    element.dispatchEvent(keydown({ ctrlKey: true, shiftKey: true }));
    element.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyV" }));
    element.dispatchEvent(paste(transfer(RICH)));

    expect(inserted).toEqual([]);
    expect(laterListener).toHaveBeenCalled();
  });

  test("Ctrl+Alt+Shift+V is not it", () => {
    element.dispatchEvent(keydown({ ctrlKey: true, shiftKey: true, altKey: true }));
    element.dispatchEvent(paste(transfer(RICH)));

    expect(inserted).toEqual([]);
  });

  test("a pasted file still goes in as an attachment", () => {
    element.dispatchEvent(keydown({ ctrlKey: true, shiftKey: true }));
    const file = new File(["x"], "a.png", { type: "image/png" });
    const event = paste(transfer({}, [file]));
    element.dispatchEvent(event);

    expect(inserted).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
    expect(laterListener).toHaveBeenCalled();
  });

  test("Cmd+Shift+V reads the clipboard's text itself", async () => {
    const readText = jest.fn().mockResolvedValue("one\r\ntwo");
    Object.defineProperty(navigator, "clipboard", {
      value: { readText },
      configurable: true,
    });
    const event = keydown({ metaKey: true, shiftKey: true });
    element.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(inserted).toEqual(["one\ntwo"]);
  });

  test("Cmd+Shift+V says so when clipboard access is refused", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { readText: jest.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    element.dispatchEvent(keydown({ metaKey: true, shiftKey: true }));

    await Promise.resolve();
    await Promise.resolve();
    expect(inserted).toEqual([]);
    expect(toast.error).toHaveBeenCalled();
  });

  test("without the async clipboard Cmd+Shift+V marks the browser's paste", () => {
    element.dispatchEvent(keydown({ metaKey: true, shiftKey: true }));
    element.dispatchEvent(paste(transfer(RICH)));

    expect(inserted).toEqual(["Bold and a link\nsecond line"]);
  });
});
