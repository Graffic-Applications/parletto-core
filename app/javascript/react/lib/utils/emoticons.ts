// Typed emoticons the composer turns into emoji, as Slack's "Convert my
// typed emoticons to emoji" does (PCORE-865). users.convert_emoticons turns
// it off; the API reads true when unset.
export const EMOTICONS: Record<string, string> = {
  ":)": "🙂",
  ":-)": "🙂",
  ":(": "🙁",
  ":-(": "🙁",
  ";)": "😉",
  ";-)": "😉",
  ":D": "😃",
  ":-D": "😃",
  ":P": "😛",
  ":-P": "😛",
  ":p": "😛",
  ":-p": "😛",
  ":O": "😮",
  ":-O": "😮",
  ":o": "😮",
  ":-o": "😮",
  ":/": "😕",
  ":-/": "😕",
  ":'(": "😢",
  "<3": "❤️",
  "</3": "💔",
  ":|": "😐",
  ":-|": "😐",
  "8)": "😎",
  "B)": "😎",
  ":*": "😘",
  ":-*": "😘",
  ">:(": "😠",
  ">:-(": "😠",
};

export interface Emoticon {
  /** Where the emoticon is in the text, end exclusive */
  range: [number, number];
  emoji: string;
}

/**
 * The emoticon that ends at `end` and is a whole token: at the start of a
 * line or after whitespace. So "https://" and "f(:)" stay text.
 */
export function findEmoticon(text: string, end: number): Emoticon | null {
  const token = text.slice(0, end).match(/(?:^|\s)(\S{2,4})$/)?.[1];
  if (!token || !Object.prototype.hasOwnProperty.call(EMOTICONS, token)) {
    return null;
  }
  return { range: [end - token.length, end], emoji: EMOTICONS[token] };
}
