// The emoji someone reacted with or picked last, newest first, kept on the
// account (users.recent_emoji) so the phone and the desktop show the same
// quick reactions. The server records them; the client mirrors each one at
// once so the next long press already has it.

// Shown when there is no history yet, and after it to fill the row
export const FALLBACK_QUICK_REACTIONS = ["👍", "❤️", "😂"];

// The server keeps as many (User::RECENT_EMOJI_MAX)
export const RECENT_EMOJI_MAX = 20;

// How many the phone's long-press sheet and the desktop toolbar show
export const SHEET_QUICK_REACTIONS = 6;
export const TOOLBAR_QUICK_REACTIONS = 3;

// Fired on the window with the emoji as detail; AuthContext updates the user
export const RECENT_EMOJI_EVENT = "parletto:recent-emoji";

// The list with emoji first, once, cut to the server's length
export const pushRecentEmoji = (recent: string[], emoji: string): string[] =>
  [emoji, ...recent.filter((e) => e !== emoji)].slice(0, RECENT_EMOJI_MAX);

const CUSTOM_EMOJI = /^:([^:\s]+):$/;

// The quick reactions: the recent ones newest first, then the fixed three,
// count at most. A custom emoji ":name:" is left out unless isCustomAvailable
// says the organization has it (the list is the person's, across
// organizations).
export const quickReactions = (
  recent: readonly string[] | null | undefined,
  count: number,
  isCustomAvailable: (name: string) => boolean = () => true
): string[] => {
  const usable = (recent ?? []).filter((emoji) => {
    const custom = CUSTOM_EMOJI.exec(emoji);
    return !custom || isCustomAvailable(custom[1]);
  });
  return Array.from(new Set([...usable, ...FALLBACK_QUICK_REACTIONS])).slice(
    0,
    count
  );
};

// Mirror an emoji the server has just recorded
export const announceRecentEmoji = (emoji: string) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(RECENT_EMOJI_EVENT, { detail: emoji }));
};
