/**
 * PCORE-946: Cmd/Ctrl+Shift+C at a caret turns inline code on for what is
 * typed next, as in Slack, until it's pressed again or the caret leaves the
 * code. Runs against the real Trix, where inline code isn't inheritable.
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { useTrixShortcuts } from "../../../app/javascript/react/lib/hooks/useTrixShortcuts";
import { INLINE_CODE_ATTRIBUTE } from "../../../app/javascript/react/lib/utils/trixMarkdownShortcuts";
import type {
  TrixEditor,
  TrixEditorElement,
} from "../../../app/javascript/react/lib/types/trix";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");
(
  window as unknown as {
    Trix: { config: { textAttributes: Record<string, unknown> } };
  }
).Trix.config.textAttributes.inlineCode = INLINE_CODE_ATTRIBUTE;

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 20));

const Harness = ({ element }: { element: TrixEditorElement }) => {
  const ref = useRef<TrixEditorElement | null>(element);
  useTrixShortcuts({ editorRef: ref, onSubmit: jest.fn() });
  return null;
};

let element: TrixEditorElement;
let editor: TrixEditor;
let root: Root;

beforeAll(() => {
  // Trix warns that jsdom lacks form-associated features
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

beforeEach(async () => {
  element = document.createElement("trix-editor") as TrixEditorElement;
  document.body.appendChild(element);
  await customElements.whenDefined("trix-editor");
  await nextTask();
  editor = element.editor!;
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Harness element={element} />));
});

afterEach(() => {
  act(() => root.unmount());
  element.remove();
});

const pressCtrlShiftC = () =>
  element.dispatchEvent(
    new KeyboardEvent("keydown", {
      code: "KeyC",
      key: "C",
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
  );

// One character at a time, as typing does: Trix renders after each one
const type = (text: string) => {
  for (const char of text) editor.insertString(char);
};

/** The document's text with each inline code run in backticks. */
const marked = () => {
  const text = editor.getDocument().toString().replace(/\n$/, "");
  let result = "";
  let inCode = false;
  for (let i = 0; i < text.length; i++) {
    const code = Boolean(
      editor.getDocument().getCommonAttributesAtRange?.([i, i + 1])
        ?.inlineCode
    );
    if (code !== inCode) result += "`";
    inCode = code;
    result += text[i];
  }
  return inCode ? `${result}\`` : result;
};

it("keeps typing in code after Ctrl/Cmd+Shift+C at a caret", () => {
  type("run ");
  pressCtrlShiftC();
  type("fmt test");
  expect(marked()).toBe("run `fmt test`");
  expect(editor.attributeIsActive?.("inlineCode")).toBe(true);
});

it("ends the code when it's pressed again", () => {
  pressCtrlShiftC();
  type("fmt");
  pressCtrlShiftC();
  expect(editor.attributeIsActive?.("inlineCode")).toBe(false);
  type(" done");
  expect(marked()).toBe("`fmt` done");
});

it("ends the code once the caret leaves it", () => {
  type("a b");
  editor.setSelectedRange([1, 1]);
  pressCtrlShiftC();
  type("xy");
  expect(marked()).toBe("a`xy` b");

  editor.setSelectedRange([5, 5]);
  type("!");
  // Back at the end of the code, it's off for good, as with a backtick span
  editor.setSelectedRange([3, 3]);
  type("z");
  expect(marked()).toBe("a`xy`z b!");
});

it("still codes just the selection when text is selected", () => {
  type("hello world");
  editor.setSelectedRange([0, 5]);
  pressCtrlShiftC();
  editor.setSelectedRange([11, 11]);
  type("!");
  expect(marked()).toBe("`hello` world!");
});

it("leaves a loaded code span's end uncoded, like a backtick span", () => {
  editor.loadHTML("<div><code>fmt</code></div>");
  editor.setSelectedRange([3, 3]);
  type(" x");
  expect(marked()).toBe("`fmt` x");
});
