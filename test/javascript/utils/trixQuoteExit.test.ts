/**
 * PCORE-832: an empty quoted line leaves the quote on Enter or Backspace,
 * keeping the quoted text above it quoted. Runs against the real Trix.
 */
import {
  leaveQuote,
  shouldLeaveQuote,
} from "../../../app/javascript/react/lib/utils/trixQuoteExit";
import type {
  TrixEditor,
  TrixEditorElement,
} from "../../../app/javascript/react/lib/types/trix";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 20));

type Block = [string, string[]];

describe("leaving a quote with a real Trix editor", () => {
  let element: TrixEditorElement;
  let editor: TrixEditor;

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
  });

  afterEach(() => element.remove());

  const blocks = (): Block[] =>
    (
      editor.getDocument() as unknown as {
        getBlocks(): Array<{ toString(): string; getAttributes(): string[] }>;
      }
    )
      .getBlocks()
      .map((block) => [
        block.toString().replace(/\n$/, ""),
        block.getAttributes(),
      ]);

  /** "hello" in a quote, then Shift+Enter (Trix inserts "\n" in the block). */
  const quoteThenNewLine = () => {
    editor.loadHTML("<blockquote>hello</blockquote>");
    editor.setSelectedRange([5, 5]);
    editor.insertString("\n");
    expect(blocks()).toEqual([["hello\n", ["quote"]]]);
  };

  it("does nothing on a quoted line with text", () => {
    editor.loadHTML("<blockquote>hello</blockquote>");
    editor.setSelectedRange([5, 5]);
    expect(shouldLeaveQuote(editor, "enter")).toBe(false);
    expect(shouldLeaveQuote(editor, "backspace")).toBe(false);
  });

  it("does nothing outside a quote", () => {
    editor.loadHTML("<div>hello<br><br></div>");
    editor.setSelectedRange([6, 6]);
    expect(shouldLeaveQuote(editor, "enter")).toBe(false);
  });

  it("Enter on an empty quoted line leaves the quote, keeping the text above", () => {
    quoteThenNewLine();
    expect(shouldLeaveQuote(editor, "enter")).toBe(true);
    leaveQuote(editor);
    expect(blocks()).toEqual([
      ["hello", ["quote"]],
      ["", []],
    ]);

    editor.insertString("world");
    expect(blocks()).toEqual([
      ["hello", ["quote"]],
      ["world", []],
    ]);
  });

  it("Backspace on an empty quoted line takes only that line out", () => {
    quoteThenNewLine();
    expect(shouldLeaveQuote(editor, "backspace")).toBe(true);
    leaveQuote(editor);
    expect(blocks()).toEqual([
      ["hello", ["quote"]],
      ["", []],
    ]);
  });

  it("an empty line between quoted lines splits the quote", () => {
    editor.loadHTML("<blockquote>one<br><br>two</blockquote>");
    editor.setSelectedRange([4, 4]);
    expect(shouldLeaveQuote(editor, "backspace")).toBe(true);
    leaveQuote(editor);
    expect(blocks()).toEqual([
      ["one", ["quote"]],
      ["", []],
      ["two", ["quote"]],
    ]);
  });

  it("Enter in an empty quote removes it; Backspace leaves that to Trix", () => {
    // What "> " on an empty composer leaves
    editor.setSelectedRange([0, 0]);
    editor.activateAttribute!("quote");
    expect(blocks()).toEqual([["", ["quote"]]]);
    // Trix drops the quote itself on Backspace at a block's start
    expect(shouldLeaveQuote(editor, "backspace")).toBe(false);
    expect(shouldLeaveQuote(editor, "enter")).toBe(true);
    leaveQuote(editor);
    expect(blocks()).toEqual([["", []]]);
  });

  it("an empty first line doesn't unquote the text under it", () => {
    editor.loadHTML("<blockquote><br>below</blockquote>");
    editor.setSelectedRange([0, 0]);
    expect(shouldLeaveQuote(editor, "enter")).toBe(false);
    expect(shouldLeaveQuote(editor, "backspace")).toBe(false);
  });

  it("does nothing with a selection", () => {
    quoteThenNewLine();
    editor.setSelectedRange([0, 6]);
    expect(shouldLeaveQuote(editor, "enter")).toBe(false);
  });

  it("one undo brings the quoted line back", () => {
    quoteThenNewLine();
    leaveQuote(editor);
    editor.undo!();
    expect(blocks()).toEqual([["hello\n", ["quote"]]]);
  });
});
