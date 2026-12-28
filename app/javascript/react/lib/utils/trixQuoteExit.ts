import type { TrixEditor } from "../types/trix";

export type QuoteExitKey = "enter" | "backspace";

/**
 * True when the caret is on an empty line of a quote and `key` should take
 * that line out of the quote, as in Slack (PCORE-832). Enter does it on any
 * empty quoted line, including a quote with no text yet; Backspace only on a
 * line after the quote's first, since Trix already drops the quote when
 * Backspace is pressed at the start of a block.
 */
export function shouldLeaveQuote(
  editor: TrixEditor,
  key: QuoteExitKey
): boolean {
  if (!editor.attributeIsActive?.("quote")) return false;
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
  // The quote's first line: leave only when the whole quote is empty, so
  // Enter doesn't unquote the text below it
  return (
    key === "enter" && !!document.getBlockAtIndex?.(location.index)?.isEmpty()
  );
}

/**
 * Take the caret's empty line out of the quote, keeping the quoted lines
 * around it quoted. This is Trix's own Return on an empty line of a
 * formatted block; the composer never gets there on its own, since Enter
 * sends and Shift+Enter adds a line inside the block.
 */
export function leaveQuote(editor: TrixEditor): void {
  editor.recordUndoEntry?.("Leave quote");
  editor.insertLineBreak();
}
