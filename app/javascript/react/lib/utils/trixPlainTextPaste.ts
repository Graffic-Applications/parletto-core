/**
 * Ctrl/Cmd+Shift+V pastes the clipboard's text only, as Slack's "paste and
 * match style": no links, bold, lists or HTML. Cmd/Ctrl+V is Trix's as before.
 *
 * Ctrl+Shift+V (Windows, Linux) is Chrome's own paste-as-plain-text, so the
 * browser fires a paste event, which carries no modifier keys: the keydown
 * marks the next paste as plain. On a Mac Chrome's key for it is ⌥⇧⌘V and
 * ⌘⇧V pastes nothing, so ⌘⇧V reads the text from the clipboard itself (the
 * browser may ask once for clipboard access).
 */
import { toast } from "sonner";
import type { TrixEditorElement } from "../types/trix";
import { richContentOf } from "./trixRichContent";

export const isPlainPasteCombo = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) &&
  event.shiftKey &&
  !event.altKey &&
  event.code === "KeyV";

/** Puts text in at the caret (over the selection) as typed text. */
export function insertPlainText(
  editorElement: TrixEditorElement,
  text: string
): boolean {
  const editor = editorElement.editor;
  const plain = text.replace(/\r\n?/g, "\n");
  if (!editor || !plain) return false;
  editor.recordUndoEntry?.("Paste");
  editor.insertString(plain);
  return true;
}

/** Attaches the listeners on the editor. Returns the cleanup. */
export function attachPlainTextPasteListener(
  editorElement: TrixEditorElement
): () => void {
  let plainPastePending = false;

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isPlainPasteCombo(event)) return;
    const readText = navigator.clipboard?.readText?.bind(navigator.clipboard);
    if (event.metaKey && readText) {
      event.preventDefault();
      readText().then(
        (text) => insertPlainText(editorElement, text),
        () => toast.error("Allow clipboard access to paste as plain text.")
      );
      return;
    }
    plainPastePending = true;
  };

  // The browser pastes during the keydown, so a paste after the keyup is
  // someone else's
  const onKeyUp = () => {
    plainPastePending = false;
  };

  const onPaste = (event: ClipboardEvent) => {
    if (!plainPastePending) return;
    plainPastePending = false;
    const clipboardData = event.clipboardData;
    // Files and images still go in as attachments
    if (!clipboardData || richContentOf(clipboardData)) return;
    if (insertPlainText(editorElement, clipboardData.getData("text/plain"))) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  editorElement.addEventListener("keydown", onKeyDown, true);
  editorElement.addEventListener("keyup", onKeyUp, true);
  editorElement.addEventListener("paste", onPaste, true);
  return () => {
    editorElement.removeEventListener("keydown", onKeyDown, true);
    editorElement.removeEventListener("keyup", onKeyUp, true);
    editorElement.removeEventListener("paste", onPaste, true);
  };
}
