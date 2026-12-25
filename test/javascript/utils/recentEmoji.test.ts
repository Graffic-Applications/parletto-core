/**
 * The quick reactions are the user's recent emoji, newest first, with the
 * fixed three when there is no history (PCORE-719)
 */
import {
  FALLBACK_QUICK_REACTIONS,
  pushRecentEmoji,
  quickReactions,
  RECENT_EMOJI_MAX,
} from "../../../app/javascript/react/lib/utils/recentEmoji";

describe("quickReactions", () => {
  it("is the fixed three when there is no history", () => {
    expect(quickReactions(undefined, 6)).toEqual(["👍", "❤️", "😂"]);
    expect(quickReactions(null, 6)).toEqual(FALLBACK_QUICK_REACTIONS);
    expect(quickReactions([], 3)).toEqual(FALLBACK_QUICK_REACTIONS);
  });

  it("puts the recent emoji first, newest first, cut to the count", () => {
    const recent = ["🎉", "🙌", "👀", "🔥", "✅", "🚀", "💯", "🙏"];
    expect(quickReactions(recent, 6)).toEqual(["🎉", "🙌", "👀", "🔥", "✅", "🚀"]);
    expect(quickReactions(recent, 3)).toEqual(["🎉", "🙌", "👀"]);
  });

  it("fills a short history with the fixed three, without repeating one", () => {
    expect(quickReactions(["🎉"], 6)).toEqual(["🎉", "👍", "❤️", "😂"]);
    expect(quickReactions(["😂", "🎉"], 6)).toEqual(["😂", "🎉", "👍", "❤️"]);
    expect(quickReactions(["😂", "🎉"], 3)).toEqual(["😂", "🎉", "👍"]);
  });

  it("leaves out a custom emoji the organization doesn't have", () => {
    const has = (name: string) => name === "shipit";
    expect(quickReactions([":gone:", ":shipit:", "🎉"], 6, has)).toEqual([
      ":shipit:",
      "🎉",
      "👍",
      "❤️",
      "😂",
    ]);
  });
});

describe("pushRecentEmoji", () => {
  it("puts the emoji first and moves a repeat up instead of doubling it", () => {
    expect(pushRecentEmoji([], "👍")).toEqual(["👍"]);
    expect(pushRecentEmoji(["🎉", "👍", "🙌"], "👍")).toEqual(["👍", "🎉", "🙌"]);
  });

  it("keeps as many as the server does", () => {
    const full = Array.from({ length: RECENT_EMOJI_MAX }, (_, i) => `:e${i}:`);
    const next = pushRecentEmoji(full, "🎉");
    expect(next).toHaveLength(RECENT_EMOJI_MAX);
    expect(next[0]).toBe("🎉");
    expect(next).not.toContain(`:e${RECENT_EMOJI_MAX - 1}:`);
  });
});
