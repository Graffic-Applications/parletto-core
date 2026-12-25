import { ComponentProps, useMemo } from "react";
import EmojiPicker, {
  Categories,
  EmojiClickData,
  SuggestionMode,
} from "emoji-picker-react";
import { useCustomEmoji } from "../../contexts/CustomEmojiContext";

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

// The emoji to react with: ":name:" for a custom emoji
export const pickedEmoji = (emojiData: EmojiClickData): string =>
  emojiData.isCustom ? `:${emojiData.emoji}:` : emojiData.emoji;

// Props that add the organization's custom emoji to an EmojiPicker
export const useCustomEmojiPicker = () => {
  const { emojis } = useCustomEmoji();
  return useMemo(
    () => ({
      customEmojis: emojis.map((emoji) => ({
        id: emoji.name,
        names: [emoji.name],
        imgUrl: emoji.url as string,
      })),
      categories: CATEGORIES,
      suggestedEmojisMode: SuggestionMode.RECENT,
    }),
    [emojis]
  );
};
