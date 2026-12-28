/**
 * PCORE-832: an empty line of a quote or code block leaves the block on a
 * new line (Shift+Enter, a phone's Enter) or Backspace, keeping the text
 * above it formatted. Runs against the real Trix.
 */
import {
  leaveBlock,
  shouldLeaveBlock,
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

describe("leaving a quote or code block with a real Trix editor", () => {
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
    expect(shouldLeaveBlock(editor, "lineBreak")).toBe(false);
    expect(shouldLeaveBlock(editor, "backspace")).toBe(false);
  });

  it("does nothing outside a quote", () => {
    editor.loadHTML("<div>hello<br><br></div>");
    editor.setSelectedRange([6, 6]);
    expect(shouldLeaveBlock(editor, "lineBreak")).toBe(false);
  });

  it("a new line on an empty quoted line leaves the quote, keeping the text above", () => {
    quoteThenNewLine();
    expect(shouldLeaveBlock(editor, "lineBreak")).toBe(true);
    leaveBlock(editor);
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
    expect(shouldLeaveBlock(editor, "backspace")).toBe(true);
    leaveBlock(editor);
    expect(blocks()).toEqual([
      ["hello", ["quote"]],
      ["", []],
    ]);
  });

  it("an empty line between quoted lines splits the quote", () => {
    editor.loadHTML("<blockquote>one<br><br>two</blockquote>");
    editor.setSelectedRange([4, 4]);
    expect(shouldLeaveBlock(editor, "backspace")).toBe(true);
    leaveBlock(editor);
    expect(blocks()).toEqual([
      ["one", ["quote"]],
      ["", []],
      ["two", ["quote"]],
    ]);
  });

  it("a new line in an empty quote removes it; Backspace leaves that to Trix", () => {
    // What "> " on an empty composer leaves
    editor.setSelectedRange([0, 0]);
    editor.activateAttribute!("quote");
    expect(blocks()).toEqual([["", ["quote"]]]);
    // Trix drops the quote itself on Backspace at a block's start
    expect(shouldLeaveBlock(editor, "backspace")).toBe(false);
    expect(shouldLeaveBlock(editor, "lineBreak")).toBe(true);
    leaveBlock(editor);
    expect(blocks()).toEqual([["", []]]);
  });

  it("an empty first line doesn't unquote the text under it", () => {
    editor.loadHTML("<blockquote><br>below</blockquote>");
    editor.setSelectedRange([0, 0]);
    expect(shouldLeaveBlock(editor, "lineBreak")).toBe(false);
    expect(shouldLeaveBlock(editor, "backspace")).toBe(false);
  });

  it("does nothing with a selection", () => {
    quoteThenNewLine();
    editor.setSelectedRange([0, 6]);
    expect(shouldLeaveBlock(editor, "lineBreak")).toBe(false);
  });

  it("one undo brings the quoted line back", () => {
    quoteThenNewLine();
    leaveBlock(editor);
    editor.undo!();
    expect(blocks()).toEqual([["hello\n", ["quote"]]]);
  });

  it("a code block: a new line or Backspace on an empty line leaves it", () => {
    for (const key of ["lineBreak", "backspace"] as const) {
      editor.loadHTML("<pre>puts 1</pre>");
      editor.setSelectedRange([6, 6]);
      editor.insertString("\n");
      expect(blocks()).toEqual([["puts 1\n", ["code"]]]);
      expect(shouldLeaveBlock(editor, key)).toBe(true);
      leaveBlock(editor);
      editor.insertString("done");
      expect(blocks()).toEqual([
        ["puts 1", ["code"]],
        ["done", []],
      ]);
    }
  });

  it("a code line with text stays in the block", () => {
    editor.loadHTML("<pre>puts 1</pre>");
    editor.setSelectedRange([6, 6]);
    expect(shouldLeaveBlock(editor, "lineBreak")).toBe(false);
  });

  // Lists end on an empty item through Trix itself (handleShiftEnterInList
  // calls insertLineBreak); each item is its own block
  it("leaves lists to Trix, which ends one on an empty item", () => {
    editor.loadHTML("<ul><li>one</li></ul>");
    editor.setSelectedRange([3, 3]);
    editor.insertLineBreak();
    expect(blocks()).toEqual([
      ["one", ["bulletList", "bullet"]],
      ["", ["bulletList", "bullet"]],
    ]);
    expect(shouldLeaveBlock(editor, "lineBreak")).toBe(false);
    editor.insertLineBreak();
    editor.insertString("after");
    expect(blocks()).toEqual([
      ["one", ["bulletList", "bullet"]],
      ["after", []],
    ]);
  });
});
