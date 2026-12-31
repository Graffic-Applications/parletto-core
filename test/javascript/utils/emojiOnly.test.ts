/**
 * A message of nothing but emoji (up to 23, whitespace allowed, custom
 * emoji count) shows them large, as Slack's jumbomoji (PCORE-935).
 */
import {
  isEmojiOnly,
  JUMBO_EMOJI_MAX,
} from "../../../app/javascript/react/lib/utils/emojiOnly";
import { renderCustomEmoji } from "../../../app/javascript/react/lib/utils/customEmoji";

const body = (text: string) =>
  `<div class="trix-content">\n  <div>${text}</div>\n</div>\n`;

describe("isEmojiOnly", () => {
  it("is true for a single emoji and for several", () => {
    expect(isEmojiOnly(body("🎉"))).toBe(true);
    expect(isEmojiOnly(body("🎉🎉"))).toBe(true);
    expect(isEmojiOnly(body("🎉 👍 ❤️"))).toBe(true);
  });

  it("counts a skin-toned emoji, a ZWJ family, a flag and a keycap", () => {
    expect(isEmojiOnly(body("👍🏽"))).toBe(true);
    expect(isEmojiOnly(body("👨‍👩‍👧‍👦"))).toBe(true);
    expect(isEmojiOnly(body("🇳🇱"))).toBe(true);
    expect(isEmojiOnly(body("🏴󠁧󠁢󠁳󠁣󠁴󠁿"))).toBe(true);
    expect(isEmojiOnly(body("1️⃣"))).toBe(true);
    expect(isEmojiOnly(body("🧑🏾‍💻 👩‍❤️‍👨"))).toBe(true);
  });

  it("counts each of those as one emoji toward the maximum", () => {
    expect(isEmojiOnly(body("👨‍👩‍👧‍👦".repeat(JUMBO_EMOJI_MAX)))).toBe(true);
    expect(isEmojiOnly(body("👍🏽".repeat(JUMBO_EMOJI_MAX)))).toBe(true);
    expect(isEmojiOnly(body("🇳🇱".repeat(JUMBO_EMOJI_MAX + 1)))).toBe(false);
  });

  it("allows 23 emoji but not 24", () => {
    expect(JUMBO_EMOJI_MAX).toBe(23);
    expect(isEmojiOnly(body("🎉".repeat(23)))).toBe(true);
    expect(isEmojiOnly(body("🎉".repeat(24)))).toBe(false);
    expect(isEmojiOnly(body(`${"🎉 ".repeat(12)}<br>${"🎉".repeat(12)}`))).toBe(
      false
    );
  });

  it("is false with a word, a letter or a digit next to the emoji", () => {
    expect(isEmojiOnly(body("🎉 nice"))).toBe(false);
    expect(isEmojiOnly(body("nice 🎉"))).toBe(false);
    expect(isEmojiOnly(body("🎉!"))).toBe(false);
    expect(isEmojiOnly(body("1 🎉"))).toBe(false);
  });

  it("is false for text-style symbols and plain text", () => {
    expect(isEmojiOnly(body("©"))).toBe(false);
    expect(isEmojiOnly(body("™"))).toBe(false);
    expect(isEmojiOnly(body("hello"))).toBe(false);
    expect(isEmojiOnly(body("123"))).toBe(false);
  });

  it("allows whitespace, line breaks and a blank line between emoji", () => {
    expect(isEmojiOnly(body("🎉<br><br>🎉"))).toBe(true);
    expect(
      isEmojiOnly(
        '<div class="trix-content">\n  <div>🎉</div><div><br></div><div>👍</div>\n</div>'
      )
    ).toBe(true);
    expect(isEmojiOnly(body("&nbsp;🎉&nbsp; \uFEFF"))).toBe(true);
  });

  it("is false for an empty or blank message", () => {
    expect(isEmojiOnly("")).toBe(false);
    expect(isEmojiOnly(body(""))).toBe(false);
    expect(isEmojiOnly(body("<br>"))).toBe(false);
  });

  it("counts custom emoji images", () => {
    const emojis = new Map([["shipit", "/uploads/emoji-abc"]]);
    const render = (text: string) => renderCustomEmoji(body(text), emojis);

    expect(isEmojiOnly(render(":shipit:"))).toBe(true);
    expect(isEmojiOnly(render(":shipit: 🎉 :shipit:"))).toBe(true);
    expect(isEmojiOnly(render(":shipit:".repeat(23)))).toBe(true);
    expect(isEmojiOnly(render(`${":shipit:".repeat(12)}${"🎉".repeat(12)}`))).toBe(
      false
    );
    expect(isEmojiOnly(render(":shipit: ship it"))).toBe(false);
    // An unknown name stays text
    expect(isEmojiOnly(render(":nope:"))).toBe(false);
  });

  it("is false with an attachment, a mention, a link, code or a quote", () => {
    expect(
      isEmojiOnly(
        '<div class="trix-content"><div>🎉<action-text-attachment content-type="image/png"><figure class="attachment"><img src="/x.png"></figure></action-text-attachment></div></div>'
      )
    ).toBe(false);
    expect(
      isEmojiOnly(body('🎉 <figure class="attachment attachment--content">@Ada</figure>'))
    ).toBe(false);
    expect(isEmojiOnly(body('<a href="https://example.com">🎉</a>'))).toBe(false);
    expect(isEmojiOnly(body("<code>🎉</code>"))).toBe(false);
    expect(
      isEmojiOnly('<div class="trix-content"><blockquote>🎉</blockquote></div>')
    ).toBe(false);
  });

  it("allows emoji in bold or italics", () => {
    expect(isEmojiOnly(body("<strong>🎉</strong><em>👍</em>"))).toBe(true);
  });
});
