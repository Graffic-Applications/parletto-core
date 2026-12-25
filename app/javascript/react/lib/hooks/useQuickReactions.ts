import { useMemo } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { useCustomEmoji } from "../../contexts/CustomEmojiContext";
import { quickReactions } from "../utils/recentEmoji";

// The user's recent emoji; none outside an AuthProvider (a component test)
const useRecentEmoji = (): string[] | undefined => {
  try {
    return useAuth().user?.recent_emoji;
  } catch {
    return undefined;
  }
};

// The quick reactions to offer: the user's recent emoji newest first, the
// fixed three when there are none, and no custom emoji this organization
// doesn't have
export const useQuickReactions = (count: number): string[] => {
  const recent = useRecentEmoji();
  const { byName } = useCustomEmoji();
  return useMemo(
    () => quickReactions(recent, count, (name) => byName.has(name)),
    [recent, count, byName]
  );
};
