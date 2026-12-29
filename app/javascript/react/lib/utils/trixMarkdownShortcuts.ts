import type { TrixEditor } from "../types/trix";
import { findEmoticon, type Emoticon } from "./emoticons";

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
// A typed line break ends an emoticon too (Shift+Enter, a phone's Enter).
const LINE_BREAK_INPUT_TYPES = new Set(["insertParagraph", "insertLineBreak"]);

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

/**
 * The emoticon ended by whitespace typed from `insertStart` on (a space, a
 * line break), or null; the rightmost one when one change carries more
 * (":) there" in one go).
 */
export function findTypedEmoticon(
  text: string,
  caret: number,
  insertStart = caret - 1
): Emoticon | null {
  for (let end = caret - 1; end >= Math.max(insertStart, 1); end--) {
    if (!/\s/.test(text[end])) continue;
    const emoticon = findEmoticon(text, end);
    if (emoticon) return emoticon;
  }
  return null;
}

/**
 * True if the emoticon is code: in a code block, in inline code, or after
 * an unclosed backtick on its line (a code span still being typed).
 */
function emoticonIsCode(editor: TrixEditor, text: string, emoticon: Emoticon) {
  const [start, end] = emoticon.range;
  if (editor.attributeIsActive?.("code")) return true;
  if (hasInlineCode(editor, start, end)) return true;
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const backticks = text.slice(lineStart, start).split("`").length - 1;
  return backticks % 2 === 1;
}

/**
 * Put the emoji in place of the emoticon, the caret staying where it was
 * relative to the text. The undo entry is recorded first, so one undo
 * brings back the typed characters.
 */
export function applyEmoticon(
  editor: TrixEditor,
  emoticon: Emoticon,
  caret: number
): void {
  const [start, end] = emoticon.range;
  editor.recordUndoEntry?.("Emoticon");
  // Deleted back from its end rather than selected: on Enter's keydown a
  // selection set now hasn't taken yet, and the emoji would go in after it
  // (PCORE-779 hit the same). The caret is already there on Enter.
  if (caret !== end) editor.setSelectedRange([end, end]);
  for (let i = start; i < end; i++) editor.deleteInDirection?.("backward");
  editor.insertString(emoticon.emoji);
  const newCaret = caret - (end - start) + emoticon.emoji.length;
  if (caret !== end) editor.setSelectedRange([newCaret, newCaret]);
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
 * markers. With `convertEmoticons` on, ":) " becomes "🙂 " (PCORE-865):
 * after a typed space or line break, or on Enter before the message is sent.
 * Watches trix-change
 * rather than keydown, since phone keyboards often send key "Unidentified",
 * and only acts on changes made by typing. Returns a function that removes
 * the listeners.
 */
export function attachMarkdownShortcutListener(
  editorElement: HTMLElement,
  { convertEmoticons = false }: { convertEmoticons?: boolean } = {}
): () => void {
  const getEditor = () =>
    (editorElement as HTMLElement & { editor?: TrixEditor }).editor;
  let previousText = getEditor()?.getDocument().toString() ?? "";
  let typed = false;
  let lineBreakTyped = false;
  let undoRestoresMarker = false;
  // The document and caret right after an inline conversion
  let converted: { text: string; caret: number } | null = null;

  const onBeforeInput = (event: Event) => {
    const { inputType } = event as InputEvent;
    lineBreakTyped = LINE_BREAK_INPUT_TYPES.has(inputType);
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
    const wasLineBreak = lineBreakTyped;
    previousText = text;
    typed = false;
    lineBreakTyped = false;
    if (!(wasTyped || (wasLineBreak && convertEmoticons))) return;
    if (text.length <= before.length) return;

    const [caret, selectionEnd] = editor.getSelectedRange();
    if (caret !== selectionEnd) return;
    const insertStart = commonPrefixLength(before, text);
    let apply: (() => void) | null = null;
    const shortcut = wasTyped
      ? findMarkdownShortcut(text, caret, insertStart)
      : null;
    if (
      shortcut &&
      !BLOCK_ATTRIBUTES.some((name) => editor.attributeIsActive?.(name))
    ) {
      apply = () => applyMarkdownShortcut(editor, shortcut, caret);
    }
    const inline =
      shortcut || !wasTyped
        ? null
        : findInlineShortcut(text, caret, insertStart);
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
    const emoticon =
      apply || !convertEmoticons
        ? null
        : findTypedEmoticon(
            text,
            caret,
            // A line break typed before the document's last one shares the
            // prefix: the insertion is the length change before the caret
            Math.min(insertStart, caret - (text.length - before.length))
          );
    if (emoticon && !emoticonIsCode(editor, text, emoticon)) {
      apply = () => applyEmoticon(editor, emoticon, caret);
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

  // Enter sends the message before any change: convert the emoticon right
  // before the caret first. In the capture pass, so before the composer's
  // own Enter handler (useTrixShortcuts) submits.
  const onKeyDown = (event: KeyboardEvent) => {
    if (!convertEmoticons || event.key !== "Enter" || event.isComposing) {
      return;
    }
    if (editorElement.hasAttribute("data-autocomplete-active")) return;
    const editor = getEditor();
    if (!editor) return;
    const [caret, selectionEnd] = editor.getSelectedRange();
    if (caret !== selectionEnd) return;
    const text = editor.getDocument().toString();
    const emoticon = findEmoticon(text, caret);
    if (!emoticon || emoticonIsCode(editor, text, emoticon)) return;
    applyEmoticon(editor, emoticon, caret);
    previousText = editor.getDocument().toString();
    undoRestoresMarker = true;
  };

  editorElement.addEventListener("beforeinput", onBeforeInput, true);
  editorElement.addEventListener("trix-change", onChange);
  editorElement.addEventListener("keydown", onKeyDown, true);
  return () => {
  editorElement.removeEventListener("keydown", onKeyDown, true);
    editorElement.removeEventListener("beforeinput", onBeforeInput, true);
    editorElement.removeEventListener("trix-change", onChange);
    editorElement.removeEventListener("beforeinput", cancelNativeUndo);
  };
}
