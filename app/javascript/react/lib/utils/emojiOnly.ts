// Emoji-only messages show their emoji large, as Slack's jumbomoji: a body
// of nothing but emoji (Unicode or the organization's custom :name: images),
// whitespace and line breaks allowed, at most 23 of them, no other text and
// no attachments, mentions, links or code.

export const JUMBO_EMOJI_MAX = 23;

export const JUMBO_EMOJI_CLASS = "jumbomoji";

// Elements that may hold emoji-only text: blocks, line breaks and inline
// formatting. Anything else (attachments, mentions, links, code, quotes,
// lists) means the message is not emoji-only.
const ALLOWED_ELEMENTS = new Set([
  "DIV",
  "P",
  "BR",
  "SPAN",
  "STRONG",
  "B",
  "EM",
  "I",
  "DEL",
  "S",
]);

// One emoji: a flag, a keycap, or a pictograph with its variation selector or
// skin tone, tag sequence (subdivision flags) and ZWJ-joined parts (families,
// professions). Sticky, so each match starts where the last one ended.
const PICTOGRAPH =
  "(?:\\p{Extended_Pictographic}|\\p{Emoji_Presentation})(?:\\uFE0F|\\p{Emoji_Modifier})?";
const EMOJI = new RegExp(
  "\\p{Regional_Indicator}{2}" +
    "|[#*0-9]\\uFE0F?\\u20E3" +
    `|${PICTOGRAPH}(?:[\\u{E0020}-\\u{E007E}]+\\u{E007F})?(?:\\u200D${PICTOGRAPH})*`,
  "uy"
);

// A lone text-style symbol like © or ™ is a character, not an emoji, unless
// it carries the emoji variation selector or is part of a sequence
const EMOJI_STYLE = /\p{Emoji_Presentation}|\uFE0F|\p{Emoji_Modifier}|\u200D|\u20E3/u;

// Whitespace (\s covers the U+FEFF some keyboards leave) and zero-width spaces
const BLANK = /[\s\u200B]+/g;

// The number of emoji in text with its whitespace removed, or null when it
// has anything else or more than the maximum
const countEmoji = (text: string, max: number): number | null => {
  let count = 0;
  EMOJI.lastIndex = 0;
  while (EMOJI.lastIndex < text.length) {
    const match = EMOJI.exec(text);
    if (!match || !EMOJI_STYLE.test(match[0])) return null;
    count += 1;
    if (count > max) return null;
  }
  return count;
};

/**
 * Whether rendered message HTML (custom emoji already swapped for their
 * images) is only emoji, between 1 and JUMBO_EMOJI_MAX of them.
 */
export const isEmojiOnly = (html: string): boolean => {
  if (!html) return false;
  const template = document.createElement("template");
  template.innerHTML = html;

  let count = 0;
  const visit = (node: Node): boolean => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = (child.nodeValue ?? "").replace(BLANK, "");
        if (!text) continue;
        const found = countEmoji(text, JUMBO_EMOJI_MAX - count);
        if (found === null) return false;
        count += found;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as Element;
        if (el.tagName === "IMG" && el.hasAttribute("data-custom-emoji")) {
          count += 1;
          if (count > JUMBO_EMOJI_MAX) return false;
        } else if (!ALLOWED_ELEMENTS.has(el.tagName) || !visit(el)) {
          return false;
        }
      } else if (child.nodeType !== Node.COMMENT_NODE) {
        return false;
      }
    }
    return true;
  };

  return visit(template.content) && count > 0;
};
