import type { TrixEditor } from "../types/trix";

/** A new line (Shift+Enter, a phone's Enter) or Backspace. */
export type BlockExitKey = "lineBreak" | "backspace";

// Blocks whose lines are joined with "\n" inside the block. Lists need
// nothing here: each item is its own block, and Trix already ends the list
// on an empty item (handleShiftEnterInList, Backspace at a block's start).
const LINE_BLOCK_ATTRIBUTES = ["quote", "code"];

/**
 * True when the caret is on an empty line of a quote or code block and `key`
 * should take that line out of the block, as in Slack (PCORE-832). A new
 * line does it on any empty line, including a block with no text yet;
 * Backspace only on a line after the block's first, since Trix already drops
 * the block when Backspace is pressed at the start of a block.
 */
export function shouldLeaveBlock(
  editor: TrixEditor,
  key: BlockExitKey
): boolean {
  if (!LINE_BLOCK_ATTRIBUTES.some((name) => editor.attributeIsActive?.(name))) {
    return false;
  }
  const [caret, end] = editor.getSelectedRange();
  if (caret !== end) return false;
  const document = editor.getDocument();
  const text = document.toString();
  const lineIsEmpty =
    text[caret] === "\n" && (caret === 0 || text[caret - 1] === "\n");
  if (!lineIsEmpty) return false;
  const location = document.locationFromPosition?.(caret);
  if (!location) return false;
  if (location.offset > 0) return true;
  // The block's first line: leave only when the whole block is empty, so
  // the text below it keeps its formatting
  return (
    key === "lineBreak" &&
    !!document.getBlockAtIndex?.(location.index)?.isEmpty()
  );
}

/**
 * Take the caret's empty line out of the block, keeping the lines around it
 * formatted. This is Trix's own Return on an empty line of a formatted
 * block; Shift+Enter never gets there on its own, since it inserts a line
 * break inside the block.
 */
export function leaveBlock(editor: TrixEditor): void {
  editor.recordUndoEntry?.("Leave block");
  editor.insertLineBreak();
}
