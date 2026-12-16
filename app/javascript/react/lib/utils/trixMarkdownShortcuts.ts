import type { TrixEditor } from "../types/trix";

export type MarkdownShortcutAttribute = "code" | "number" | "bullet" | "quote";

// What a line has to start with to become a block.
const MARKERS: Array<[string, MarkdownShortcutAttribute]> = [
  ["```", "code"],
  ["1. ", "number"],
  ["* ", "bullet"],
  ["- ", "bullet"],
  ["> ", "quote"],
];

// Block attributes that already format the line: no shortcut inside them.
const BLOCK_ATTRIBUTES = ["code", "bullet", "number", "quote", "heading1"];

// beforeinput types that mean the person typed (desktop keys, phone
// keyboards). Pastes, drops and autocorrect replacements are left alone.
const TYPING_INPUT_TYPES = new Set(["insertText", "insertCompositionText"]);

export interface MarkdownShortcut {
  attribute: MarkdownShortcutAttribute;
  /** The marker at the start of the caret's line. */
  range: [number, number];
}

/**
 * The shortcut whose marker starts the caret's line and was completed by
 * text typed from `insertStart` on, or null. Lines are split on "\n" in the
 * document string, which covers both block breaks and Shift+Enter breaks.
 * `insertStart` is where the newly typed text begins: a fast typist (or a
 * test) can get several characters into one change, so "1. ab" still counts
 * when "1. " was part of it, while an old marker the caret returns to doesn't.
 */
export function findMarkdownShortcut(
  text: string,
  caret: number,
  insertStart = caret - 1
): MarkdownShortcut | null {
  if (caret <= 0) return null;
  const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
  for (const [marker, attribute] of MARKERS) {
    const markerEnd = lineStart + marker.length;
    if (
      markerEnd <= caret &&
      markerEnd > insertStart &&
      text.startsWith(marker, lineStart)
    ) {
      return { attribute, range: [lineStart, markerEnd] };
    }
  }
  return null;
}

/**
 * Remove the marker and apply the block attribute, leaving the caret where
 * it was relative to the text. The undo entry is recorded first, so one undo
 * brings back the typed characters.
 */
export function applyMarkdownShortcut(
  editor: TrixEditor,
  shortcut: MarkdownShortcut,
  caret: number
): void {
  const [start, end] = shortcut.range;
  editor.recordUndoEntry?.("Markdown shortcut");
  editor.setSelectedRange(shortcut.range);
  editor.deleteInDirection?.("backward");
  const newCaret = caret - (end - start);
  editor.setSelectedRange([newCaret, newCaret]);
  editor.activateAttribute?.(shortcut.attribute);
}

/** Length of the prefix `a` and `b` share. */
function commonPrefixLength(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a[i] === b[i]) i++;
  return i;
}

/**
 * Turn "```", "1. ", "* ", "- " and "> " typed at the start of a line into a
 * code block, numbered list, bulleted list or quote. Watches trix-change
 * rather than keydown, since phone keyboards often send key "Unidentified",
 * and only acts on changes made by typing. Returns a function that removes
 * the listeners.
 */
export function attachMarkdownShortcutListener(
  editorElement: HTMLElement
): () => void {
  const getEditor = () =>
    (editorElement as HTMLElement & { editor?: TrixEditor }).editor;
  let previousText = getEditor()?.getDocument().toString() ?? "";
  let typed = false;
  let undoRestoresMarker = false;

  const onBeforeInput = (event: Event) => {
    const { inputType } = event as InputEvent;
    if (TYPING_INPUT_TYPES.has(inputType)) {
      typed = true;
      undoRestoresMarker = false;
    } else if (inputType === "historyUndo" && undoRestoresMarker) {
      // Trix runs the undo itself and puts the caret after the restored
      // marker; the browser's own undo would then move it to the line start.
      // Cancel that one only once Trix has seen the event (Trix skips
      // cancelled events): a listener added now runs last, in the bubble pass.
      undoRestoresMarker = false;
      editorElement.addEventListener("beforeinput", cancelNativeUndo, {
        once: true,
      });
    }
  };
  const cancelNativeUndo = (event: Event) => event.preventDefault();

  const onChange = () => {
    const editor = getEditor();
    if (!editor) return;
    const text = editor.getDocument().toString();
    const before = previousText;
    const wasTyped = typed;
    previousText = text;
    typed = false;
    if (!wasTyped || text.length <= before.length) return;

    const [caret, selectionEnd] = editor.getSelectedRange();
    if (caret !== selectionEnd) return;
    const shortcut = findMarkdownShortcut(
      text,
      caret,
      commonPrefixLength(before, text)
    );
    if (!shortcut) return;
    if (BLOCK_ATTRIBUTES.some((name) => editor.attributeIsActive?.(name))) {
      return;
    }

    // Edit after Trix finishes the render that sent this event.
    queueMicrotask(() => {
      const [current] = editor.getSelectedRange();
      if (current !== caret || editor.getDocument().toString() !== text) {
        return;
      }
      applyMarkdownShortcut(editor, shortcut, caret);
      previousText = editor.getDocument().toString();
      undoRestoresMarker = true;
    });
  };

  editorElement.addEventListener("beforeinput", onBeforeInput, true);
  editorElement.addEventListener("trix-change", onChange);
  return () => {
    editorElement.removeEventListener("beforeinput", onBeforeInput, true);
    editorElement.removeEventListener("trix-change", onChange);
    editorElement.removeEventListener("beforeinput", cancelNativeUndo);
  };
}
