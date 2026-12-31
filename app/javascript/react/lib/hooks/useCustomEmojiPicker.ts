import { ComponentProps, useMemo } from "react";
import EmojiPicker, {
  Categories,
  EmojiClickData,
  SuggestionMode,
} from "emoji-picker-react";
import { useCustomEmoji } from "../../contexts/CustomEmojiContext";
import { CustomEmoji } from "../../types";
import { customEmojiName } from "../utils/customEmoji";

// The picker's categories in its own order and with its own names, except
// for its custom group, named "Custom", and its suggested one: the emoji
// picked last, newest first, as in the quick reactions (this device's
// picks; the quick reactions' list is the account's)
const CATEGORIES: ComponentProps<typeof EmojiPicker>["categories"] = [
  { category: Categories.SUGGESTED, name: "Recently Used" },
  { category: Categories.CUSTOM, name: "Custom" },
  { category: Categories.SMILEYS_PEOPLE, name: "Smileys & People" },
  { category: Categories.ANIMALS_NATURE, name: "Animals & Nature" },
  { category: Categories.FOOD_DRINK, name: "Food & Drink" },
  { category: Categories.TRAVEL_PLACES, name: "Travel & Places" },
  { category: Categories.ACTIVITIES, name: "Activities" },
  { category: Categories.OBJECTS, name: "Objects" },
  { category: Categories.SYMBOLS, name: "Symbols" },
  { category: Categories.FLAGS, name: "Flags" },
];

const CUSTOM_NAME = /^[a-z0-9_-]+$/;

// The emoji to react with: ":name:" for a custom emoji. An entry for the
// aliases of a standard emoji has that emoji as its id, so picking it gives
// the emoji itself.
export const pickedEmoji = (emojiData: EmojiClickData): string =>
  emojiData.isCustom && CUSTOM_NAME.test(emojiData.emoji)
    ? `:${emojiData.emoji}:`
    : emojiData.emoji;

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The picker shows custom emoji as images, so a standard emoji with
// aliases gets one of its own: the emoji drawn in the system's font
export const emojiImageUrl = (char: string): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><text x="32" y="34" font-size="52" text-anchor="middle" dominant-baseline="middle">${escapeXml(char)}</text></svg>`
  )}`;

interface PickerCustomEmoji {
  id: string;
  names: string[];
  imgUrl: string;
}

/**
 * The picker's custom emoji: the organization's own, each with its aliases
 * among its names so searching "ship" finds :shipit:, then one entry per
 * standard emoji that has aliases, found by them (searching "lgtm" finds
 * 👍). The picker can't add names to its own emoji.
 */
export const pickerCustomEmojis = (
  emojis: readonly CustomEmoji[],
  aliases: readonly CustomEmoji[]
): PickerCustomEmoji[] => {
  const byId = new Map<string, PickerCustomEmoji>();
  emojis.forEach((emoji) =>
    byId.set(emoji.name, {
      id: emoji.name,
      names: [emoji.name],
      imgUrl: emoji.url as string,
    })
  );
  const standard: PickerCustomEmoji[] = [];
  aliases.forEach((alias) => {
    const target = alias.alias_for as string;
    const custom = customEmojiName(target);
    const id = custom ?? target;
    let entry = byId.get(id);
    if (!entry) {
      if (custom) return;
      entry = { id, names: [], imgUrl: emojiImageUrl(target) };
      byId.set(id, entry);
      standard.push(entry);
    }
    entry.names.push(alias.name);
  });
  return [...emojis.map((emoji) => byId.get(emoji.name)!), ...standard];
};

// Props that add the organization's custom emoji to an EmojiPicker
export const useCustomEmojiPicker = () => {
  const { emojis, aliases } = useCustomEmoji();
  return useMemo(
    () => ({
      customEmojis: pickerCustomEmojis(emojis, aliases),
      categories: CATEGORIES,
      suggestedEmojisMode: SuggestionMode.RECENT,
    }),
    [emojis, aliases]
  );
};
