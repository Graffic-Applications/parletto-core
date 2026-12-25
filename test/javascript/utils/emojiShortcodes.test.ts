/**
 * ":thu" in the composer: the shortcode before the caret, and the standard
 * and custom emoji it matches (PCORE-717).
 */
import {
  emojiQuery,
  loadStandardEmoji,
  matchEmoji,
  standardEmojiFrom,
} from "../../../app/javascript/react/lib/utils/emojiShortcodes";

describe("emojiQuery", () => {
  it("takes a colon and two or more shortcode characters before the caret", () => {
    expect(emojiQuery(":thu")).toBe("thu");
    expect(emojiQuery("great :Thu")).toBe("thu");
    expect(emojiQuery("yes (:+1")).toBe("+1");
    expect(emojiQuery("line\n:sweat_sm")).toBe("sweat_sm");
  });

  it("ignores one character, times, URLs and a finished :name:", () => {
    expect(emojiQuery(":t")).toBeNull();
    expect(emojiQuery("at 10:30")).toBeNull();
    expect(emojiQuery("https://example")).toBeNull();
    expect(emojiQuery(":shipit:")).toBeNull();
    expect(emojiQuery(":thu up")).toBeNull();
  });
});

describe("matchEmoji", () => {
  const standard = standardEmojiFrom({
    smileys_people: [
      { n: ["smile", "smiling face with open mouth and smiling eyes"], u: "1f604" },
      { n: ["sweat smile", "smiling face with open mouth and cold sweat"], u: "1f605" },
      { n: ["+1", "thumbsup", "thumbs up sign"], u: "1f44d" },
      { n: ["-1", "thumbsdown", "thumbs down sign"], u: "1f44e" },
    ],
    symbols: [{ n: ["relaxed", "white smiling face"], u: "263a-fe0f" }],
  });

  it("turns the picker's data into characters and underscored shortcodes", () => {
    expect(standard[1]).toEqual({
      char: "😅",
      names: ["sweat_smile", "smiling_face_with_open_mouth_and_cold_sweat"],
    });
    expect(standard[4].char).toBe("☺️");
  });

  it("ranks the name itself, then a prefix, then a word in it, then anywhere", () => {
    expect(matchEmoji("smil", standard).map((e) => e.name)).toEqual([
      "smile",
      "smiling_face_with_open_mouth_and_cold_sweat",
      "white_smiling_face",
    ]);
    expect(matchEmoji("smile", standard).map((e) => e.name)).toEqual([
      "smile",
      "sweat_smile",
    ]);
    expect(matchEmoji("umbsu", standard).map((e) => e.name)).toEqual(["thumbsup"]);
  });

  it("shows the shortest matching name and inserts the character", () => {
    expect(matchEmoji("thu", standard)).toEqual([
      { id: 0, name: "thumbsup", insert: "👍", char: "👍" },
      { id: 1, name: "thumbsdown", insert: "👎", char: "👎" },
    ]);
  });

  it("offers custom emoji first, inserting their :name:", () => {
    const custom = [
      { name: "thumbsup_parrot", url: "/uploads/parrot.png" },
      { name: "broken", url: null },
    ];
    expect(matchEmoji("thumbs", standard, custom)[0]).toEqual({
      id: 0,
      name: "thumbsup_parrot",
      insert: ":thumbsup_parrot:",
      imageUrl: "/uploads/parrot.png",
    });
    expect(matchEmoji("broken", standard, custom)).toEqual([]);
  });

  it("stops at the limit", () => {
    expect(matchEmoji("s", standard, [], 2)).toHaveLength(2);
  });
});

describe("loadStandardEmoji", () => {
  it("loads emoji-picker-react's own data with 👍 under :+1: and :thumbsup:", async () => {
    const emoji = await loadStandardEmoji();
    expect(emoji.length).toBeGreaterThan(1500);
    expect(matchEmoji("thu", emoji)[0]).toMatchObject({ name: "thumbsup", char: "👍" });
    expect(matchEmoji("+1", emoji)[0]).toMatchObject({ name: "+1", char: "👍" });
    expect(matchEmoji("tada", emoji)[0]).toMatchObject({ char: "🎉" });
  });
});
