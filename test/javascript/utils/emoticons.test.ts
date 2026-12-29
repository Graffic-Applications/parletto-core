/**
 * PCORE-865: Slack's typed emoticons and the emoji they become.
 */
import {
  EMOTICONS,
  findEmoticon,
} from "../../../app/javascript/react/lib/utils/emoticons";

describe("EMOTICONS", () => {
  it.each([
    [":)", "🙂"],
    [":-)", "🙂"],
    [":(", "🙁"],
    [":-(", "🙁"],
    [";)", "😉"],
    [";-)", "😉"],
    [":D", "😃"],
    [":-D", "😃"],
    [":P", "😛"],
    [":p", "😛"],
    [":-P", "😛"],
    [":O", "😮"],
    [":o", "😮"],
    [":/", "😕"],
    [":'(", "😢"],
    ["<3", "❤️"],
    ["</3", "💔"],
    [":|", "😐"],
    ["8)", "😎"],
    ["B)", "😎"],
    [":*", "😘"],
    [">:(", "😠"],
  ])("%p is %s", (emoticon, emoji) => {
    expect(EMOTICONS[emoticon]).toBe(emoji);
  });

  it("has no lowercase :d, which is too often text", () => {
    expect(EMOTICONS[":d"]).toBeUndefined();
  });

  it("keeps every emoticon short and free of spaces", () => {
    for (const emoticon of Object.keys(EMOTICONS)) {
      expect(emoticon).toMatch(/^\S{2,4}$/);
    }
  });
});

describe("findEmoticon", () => {
  it.each([
    [":)", [0, 2], "🙂"],
    ["hi :)", [3, 5], "🙂"],
    ["one\n<3", [4, 6], "❤️"],
    ["so >:(", [3, 6], "😠"],
    ["ok\t:D", [3, 5], "😃"],
  ])("finds the emoticon ending %p", (text, range, emoji) => {
    expect(findEmoticon(text, text.length)).toEqual({ range, emoji });
  });

  it.each([
    "https:/",
    "see http://",
    "f(:)",
    "a:)",
    "x8)",
    "10:30",
    ":)x",
    "hello",
    "",
  ])("leaves %p alone", (text) => {
    expect(findEmoticon(text, text.length)).toBeNull();
  });

  it("looks only at the text before `end`", () => {
    expect(findEmoticon(":) and more", 2)).toEqual({
      range: [0, 2],
      emoji: "🙂",
    });
  });

  it("ignores names on Object.prototype", () => {
    expect(findEmoticon("toString", 8)).toBeNull();
  });
});
