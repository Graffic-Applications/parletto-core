import type { TrixEditor } from "../types/trix";

// A single token that is unmistakably a URL: an http(s) scheme or a leading
// "www.", followed by a dotted host. Deliberately stricter than the paste
// handler's isUrl(), since this links text the user never asked to link.
const BARE_URL = /^(?:https?:\/\/|www\.)[^\s/?#.]+(?:\.[^\s/?#.]+)+(?:[/?#]\S*)?$/i;

// Sentence punctuation that usually ends the sentence, not the URL.
const TRAILING_PUNCTUATION = /[.,;:!?'"]+$/;

/** True when `text` is one bare URL token (http(s)://… or www.…). */
export function isBareUrl(text: string): boolean {
  return BARE_URL.test(text);
}

/** The href to store for a bare URL: scheme-less "www." links get https://. */
export function normalizeUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/**
 * Find the URL that ends at `caret` in `text`, i.e. the whitespace-delimited
 * token just before the caret minus leading quotes/brackets, trailing sentence
 * punctuation and an unbalanced closing parenthesis. Returns its range and href, or null.
 */
export function findUrlBeforeCaret(
  text: string,
  caret: number
): { range: [number, number]; href: string } | null {
  const before = text.slice(0, caret);
  // ￼ is the placeholder character Trix uses for attachments.
  let start = before.search(/[^\s￼]*$/);
  let token = before.slice(start);
  const opening = token.match(/^[("'[<]+/)?.[0] ?? "";
  start += opening.length;
  token = token.slice(opening.length);
  token = token.replace(TRAILING_PUNCTUATION, "");
  if (token.endsWith(")") && !token.includes("(")) {
    token = token.slice(0, -1).replace(TRAILING_PUNCTUATION, "");
  }
  if (!isBareUrl(token)) return null;
  return { range: [start, start + token.length], href: normalizeUrl(token) };
}

/** Apply `href` to `range`, then leave a collapsed caret at `caret`. */
export function linkRange(
  editor: TrixEditor,
  range: [number, number],
  href: string,
  caret: number
): void {
  editor.setSelectedRange(range);
  // With a collapsed selection Trix inserts the href as new linked text, so
  // only link when the range really was selected: typing fast, it may not
  // be yet, and the URL was sent twice (PCORE-779). Left plain, it is
  // linked when the message is shown.
  const [start, end] = editor.getSelectedRange();
  if (start === range[0] && end === range[1]) {
    editor.activateAttribute?.("href", href);
  }
  editor.setSelectedRange([caret, caret]);
}

/**
 * Insert a pasted bare URL at the (collapsed) selection as a link. Returns
 * false, leaving the paste to Trix, when `pasted` is not a bare URL.
 */
export function insertLinkedUrl(editor: TrixEditor, pasted: string): boolean {
  const url = pasted.trim();
  if (!isBareUrl(url)) return false;
  const [start] = editor.getSelectedRange();
  editor.insertString(url);
  const end = start + url.length;
  linkRange(editor, [start, end], normalizeUrl(url), end);
  return true;
}

/**
 * Link a URL the user just typed when they follow it with a space. Listens in
 * the capture phase so the link is in place before Trix inserts the space.
 * Not on Enter: it raced the Enter-to-send handler, which then sent the URL
 * twice or unlinked (PCORE-779). A sent message's URLs are linked when it is
 * shown (MessagesHelper#link_bare_urls), however they were typed.
 */
export function attachAutoLinkListener(editorElement: HTMLElement): void {
  editorElement.addEventListener(
    "keydown",
    (event: KeyboardEvent) => {
      if (event.key !== " ") return;
      if (event.isComposing) return;
      const editor = (editorElement as HTMLElement & { editor?: TrixEditor })
        .editor;
      if (!editor) return;

      const [caret, selectionEnd] = editor.getSelectedRange();
      if (caret !== selectionEnd) return;
      const match = findUrlBeforeCaret(editor.getDocument().toString(), caret);
      if (!match) return;

      // Leave existing links (possibly to a different href) alone.
      editor.setSelectedRange(match.range);
      if (editor.attributeIsActive?.("href")) {
        editor.setSelectedRange([caret, caret]);
        return;
      }
      linkRange(editor, match.range, match.href, caret);
    },
    true
  );
}
