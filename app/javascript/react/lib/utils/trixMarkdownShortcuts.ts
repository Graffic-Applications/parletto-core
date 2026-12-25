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

export type InlineShortcutAttribute =
  | "bold"
  | "italic"
  | "strike"
  | "inlineCode";

// The character on each side of a span, as in Slack.
const INLINE_MARKERS: Record<string, InlineShortcutAttribute> = {
  "*": "bold",
  _: "italic",
  "~": "strike",
  "`": "inlineCode",
};

/** Trix text attribute for `code` inside a line (the "code" attribute is the block). */
export const INLINE_CODE_ATTRIBUTE = {
  tagName: "code",
  inheritable: false,
};

// Trix's text for an attachment: a span with one isn't formatted.
const OBJECT_REPLACEMENT = "\uFFFC";

const isWordChar = (char: string | undefined) =>
  char !== undefined && /[\p{L}\p{N}_]/u.test(char);
const isSpace = (char: string | undefined) =>
  char !== undefined && /\s/.test(char);

export interface InlineShortcut {
  attribute: InlineShortcutAttribute;
  /** Positions of the opening and closing marker. */
  open: number;
  close: number;
}

/**
 * The span closed by a marker typed from `insertStart` on, or null. Usually
 * the closing marker is right before the caret, but one change can carry more
 * (a phone keyboard commits "hi* " at once, a fast typist gets "*hi* there"
 * into one render), so the rightmost closing marker in the typed text counts.
 * Markers have to sit at word boundaries, so "snake_case_name" and "2*3*4"
 * stay text, the span can't be empty or start or end with a space, and it
 * stays on one line.
 */
export function findInlineShortcut(
  text: string,
  caret: number,
  insertStart = caret - 1
): InlineShortcut | null {
  for (let close = caret - 1; close >= Math.max(insertStart, 0); close--) {
    const shortcut = inlineShortcutClosedAt(text, close);
    if (shortcut) return shortcut;
  }
  return null;
}

/** The span whose closing marker is at `close`, or null. */
function inlineShortcutClosedAt(
  text: string,
  close: number
): InlineShortcut | null {
  const marker = text[close];
  const attribute = INLINE_MARKERS[marker];
  if (!attribute) return null;
  const before = text[close - 1];
  if (before === undefined || isSpace(before) || before === marker) return null;
  const after = text[close + 1];
  if (isWordChar(after) || after === marker) return null;

  const lineStart = text.lastIndexOf("\n", close - 1) + 1;
  for (let open = close - 2; open >= lineStart; open--) {
    if (text[open] !== marker) continue;
    const opensSpan =
      (open === lineStart ||
        (!isWordChar(text[open - 1]) && text[open - 1] !== marker)) &&
      !isSpace(text[open + 1]);
    if (opensSpan) {
      if (text.slice(open, close).includes(OBJECT_REPLACEMENT)) return null;
      return { attribute, open, close };
    }
    // Code ends at the nearest backtick
    if (marker === "`") return null;
  }
  return null;
}

/**
 * Remove both markers and format the text between them, leaving the caret
 * where it was relative to the text and typing on unformatted. The undo
 * entry is recorded first, so one undo brings back the markers.
 */
export function applyInlineShortcut(
  editor: TrixEditor,
  shortcut: InlineShortcut,
  caret: number
): void {
  const { attribute, open, close } = shortcut;
  editor.recordUndoEntry?.("Markdown shortcut");
  editor.setSelectedRange([close, close + 1]);
  editor.deleteInDirection?.("backward");
  editor.setSelectedRange([open, open + 1]);
  editor.deleteInDirection?.("backward");
  editor.setSelectedRange([open, close - 1]);
  editor.activateAttribute?.(attribute);
  const newCaret = caret - 2;
  editor.setSelectedRange([newCaret, newCaret]);
  editor.deactivateAttribute?.(attribute);
}

/** True if any character in [from, to) is already inline code. */
function hasInlineCode(editor: TrixEditor, from: number, to: number) {
  const document = editor.getDocument();
  for (let position = from; position < to; position++) {
    const attributes = document.getCommonAttributesAtRange?.([
      position,
      position + 1,
    ]);
    if (attributes?.inlineCode) return true;
  }
  return false;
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
 * code block, numbered list, bulleted list or quote, and *bold*, _italic_,
 * ~strike~ and `code` into formatted text once the closing marker is typed
 * (PCORE-723). Backspace or undo right after an inline one brings back the
 * markers. Watches trix-change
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
  // The document and caret right after an inline conversion
  let converted: { text: string; caret: number } | null = null;

  const onBeforeInput = (event: Event) => {
    const { inputType } = event as InputEvent;
    if (TYPING_INPUT_TYPES.has(inputType)) {
      typed = true;
      undoRestoresMarker = false;
      converted = null;
    } else if (inputType === "deleteContentBackward" && converted) {
      // Like Slack: Backspace right after the conversion takes it back.
      // Cancelled here, in the capture pass, so Trix deletes nothing.
      const editor = getEditor();
      const { caret, text } = converted;
      converted = null;
      undoRestoresMarker = false;
      if (!editor?.undo || !event.cancelable) return;
      const [start, end] = editor.getSelectedRange();
      if (
        start === caret &&
        end === caret &&
        editor.getDocument().toString() === text
      ) {
        event.preventDefault();
        editor.undo();
        previousText = editor.getDocument().toString();
      }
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
    const insertStart = commonPrefixLength(before, text);
    let apply: (() => void) | null = null;
    const shortcut = findMarkdownShortcut(text, caret, insertStart);
    if (
      shortcut &&
      !BLOCK_ATTRIBUTES.some((name) => editor.attributeIsActive?.(name))
    ) {
      apply = () => applyMarkdownShortcut(editor, shortcut, caret);
    }
    const inline = shortcut ? null : findInlineShortcut(text, caret, insertStart);
    if (
      inline &&
      !editor.attributeIsActive?.("code") &&
      !hasInlineCode(editor, inline.open, inline.close + 1)
    ) {
      apply = () => {
        applyInlineShortcut(editor, inline, caret);
        converted = {
          text: editor.getDocument().toString(),
          caret: caret - 2,
        };
      };
    }
    if (!apply) return;
    const convert = apply;

    // Edit after Trix finishes the render that sent this event.
    queueMicrotask(() => {
      const [current] = editor.getSelectedRange();
      if (current !== caret || editor.getDocument().toString() !== text) {
        return;
      }
      convert();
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
