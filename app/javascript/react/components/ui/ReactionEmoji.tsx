import React from "react";
import { useCustomEmoji } from "../../contexts/CustomEmojiContext";
import {
  CUSTOM_EMOJI_CLASS,
  customEmojiName,
} from "../../lib/utils/customEmoji";

// A reaction's emoji: the image of a custom emoji, the emoji an alias
// names, or the text as stored, which is how a deleted custom emoji shows
// as ":name:"
export const ReactionEmoji: React.FC<{ emoji: string }> = ({ emoji }) => {
  const { byName, standardAliases } = useCustomEmoji();
  const name = customEmojiName(emoji);
  const url = name ? byName.get(name) : undefined;
  const aliased = name ? standardAliases.get(name) : undefined;

  if (aliased) return <>{aliased}</>;
  if (!url) return <>{emoji}</>;
  return (
    <img
      src={url}
      alt={emoji}
      className={CUSTOM_EMOJI_CLASS}
      data-custom-emoji={name ?? undefined}
      draggable={false}
    />
  );
};
