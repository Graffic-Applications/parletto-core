/**
 * PCORE-239: :name: of an organization's custom emoji shows its image in a
 * message; unknown names, including deleted emoji, stay as text.
 */
import {
  customEmojiName,
  renderCustomEmoji,
} from "../../../app/javascript/react/lib/utils/customEmoji";
import { pickedEmoji } from "../../../app/javascript/react/lib/hooks/useCustomEmojiPicker";
import type { EmojiClickData } from "emoji-picker-react";

const emojis = new Map([
  ["shipit", "/uploads/organizations/1/icons/emoji-abc"],
  ["party-parrot", "/uploads/organizations/1/icons/emoji-def"],
]);

const parse = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
};

describe("renderCustomEmoji", () => {
  it("replaces :name: with the emoji's image", () => {
    const div = parse(renderCustomEmoji("<div>Ready :shipit: now</div>", emojis));
    const img = div.querySelector("img[data-custom-emoji='shipit']") as HTMLImageElement;

    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe("/uploads/organizations/1/icons/emoji-abc");
    expect(img.alt).toBe(":shipit:");
    expect(img.className).toBe("custom-emoji");
    expect(div.textContent).toBe("Ready  now");
  });

  it("replaces every known name, next to each other too", () => {
    const div = parse(
      renderCustomEmoji("<div>:shipit::party-parrot: and :shipit:</div>", emojis)
    );
    expect(
      Array.from(div.querySelectorAll("img")).map((img) => img.alt)
    ).toEqual([":shipit:", ":party-parrot:", ":shipit:"]);
  });

  it("leaves unknown names as text", () => {
    const html = "<div>:nope: at 10:30:00 and :Shipit:</div>";
    expect(renderCustomEmoji(html, emojis)).toBe(html);
  });

  it("finds a known name after an unknown one sharing its colon", () => {
    const div = parse(renderCustomEmoji("<div>:nope:shipit:</div>", emojis));
    expect(div.textContent).toBe(":nope");
    expect(div.querySelector("img")?.alt).toBe(":shipit:");
  });

  it("leaves code, and attributes, as they are", () => {
    const html =
      '<div><pre>:shipit:</pre><code>:shipit:</code><a href="https://x.test/:shipit:" title=":shipit:">link</a></div>';
    expect(renderCustomEmoji(html, emojis)).toBe(html);
  });

  it("keeps escaped markup in the text escaped", () => {
    const html = "<div>&lt;img src=x onerror=alert(1)&gt; :shipit:</div>";
    const div = parse(renderCustomEmoji(html, emojis));
    expect(div.querySelectorAll("img")).toHaveLength(1);
    expect(div.textContent).toBe("<img src=x onerror=alert(1)> ");
  });

  it("returns the HTML unchanged without custom emoji", () => {
    const html = "<div>:shipit:</div>";
    expect(renderCustomEmoji(html, new Map())).toBe(html);
  });
});

describe("customEmojiName", () => {
  it("reads the name of a custom reaction only", () => {
    expect(customEmojiName(":shipit:")).toBe("shipit");
    expect(customEmojiName("👍")).toBeNull();
    expect(customEmojiName("shipit")).toBeNull();
  });
});

describe("pickedEmoji", () => {
  it("is :name: for a custom emoji and the character otherwise", () => {
    expect(pickedEmoji({ emoji: "shipit", isCustom: true } as EmojiClickData)).toBe(":shipit:");
    expect(pickedEmoji({ emoji: "🎉", isCustom: false } as EmojiClickData)).toBe("🎉");
  });
});
