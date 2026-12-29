import { useMemo } from "react";
import { useCustomEmoji } from "../../contexts/CustomEmojiContext";
import { quickReactions } from "../utils/recentEmoji";
import { useOptionalAuth } from "./useOptionalAuth";
import { useSkinTone } from "./useSkinTone";

// The quick reactions the user chose and their recent emoji; none outside
// an AuthProvider (a component test)
const useAccountEmoji = () => {
  const user = useOptionalAuth()?.user;
  return { chosen: user?.quick_reactions, recent: user?.recent_emoji };
};

// The quick reactions to offer: the ones the user chose in Settings →
// Appearance ("My own"), then their recent emoji newest first, then the
// fixed three, and no custom emoji this organization doesn't have. Each in
// the user's skin tone: 👍 reads 👍🏽, and a 👍🏿 from before a change of tone
// reads 👍🏽 too.
export const useQuickReactions = (count: number): string[] => {
  const { chosen, recent } = useAccountEmoji();
  const { skinTone } = useSkinTone();
  const { byName } = useCustomEmoji();
  return useMemo(
    () =>
      quickReactions(
        [...(chosen ?? []), ...(recent ?? [])],
        count,
        (name) => byName.has(name),
        skinTone
      ),
    [chosen, recent, count, byName, skinTone]
  );
};
