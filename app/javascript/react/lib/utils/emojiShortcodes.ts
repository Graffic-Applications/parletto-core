// ":name" suggestions in the composer. The standard emoji and their
// names come from emoji-picker-react's own data (the picker shows the same
// set), loaded on the first ":" so the main bundle doesn't carry them twice.
// Its first name is the Slack-style shortcode with spaces for underscores:
// "+1", "tada", "sweat smile".

export interface StandardEmoji {
  // The emoji itself
  char: string;
  // Shortcodes, spaces made underscores: ["+1", "thumbsup", "thumbs_up_sign"]
  names: string[];
}

export interface EmojiSuggestion {
  id: number;
  // The shortcode shown, without colons
  name: string;
  // What a pick inserts: the emoji, or ":name:" for a custom emoji
  insert: string;
  // A standard emoji's character
  char?: string;
  // A custom emoji's image
  imageUrl?: string;
}

export interface CustomEmojiLike {
  name: string;
  url?: string | null;
  // An alias's emoji: "👍", or ":shipit:" for a custom one (with its url)
  alias_for?: string | null;
}

// Two characters after the colon at the start or after a space or "(", so
// "10:30" and "https://" don't open the list
const QUERY = /(?:^|[\s(]):([a-z0-9_+-]{2,})$/i;

export const MAX_EMOJI_SUGGESTIONS = 8;

/** The shortcode being typed before the caret, ":thu" → "thu" */
export const emojiQuery = (beforeCursor: string): string | null => {
  const match = beforeCursor.match(QUERY);
  return match ? match[1].toLowerCase() : null;
};

const charOf = (unified: string) =>
  String.fromCodePoint(...unified.split("-").map((hex) => parseInt(hex, 16)));

type PickerData = Record<string, { n: string[]; u: string }[]>;

export const standardEmojiFrom = (data: PickerData): StandardEmoji[] =>
  Object.values(data).flatMap((group) =>
    group.map((emoji) => ({
      char: charOf(emoji.u),
      names: emoji.n.map((name) => name.toLowerCase().replace(/ /g, "_")),
    }))
  );

let standardEmoji: Promise<StandardEmoji[]> | null = null;
let loadedStandardEmoji: StandardEmoji[] | null = null;

/** The standard emoji if they have loaded, for a composer opened later */
export const standardEmojiIfLoaded = () => loadedStandardEmoji;

/** The standard emoji, loaded once */
export const loadStandardEmoji = (): Promise<StandardEmoji[]> => {
  standardEmoji ??= import("emoji-picker-react/src/data/emojis.json")
    .then((module) => {
      loadedStandardEmoji = standardEmojiFrom(
        ((module as { default?: PickerData }).default ?? module) as PickerData
      );
      return loadedStandardEmoji;
    })
    .catch((error) => {
      // Try again on the next ":"
      standardEmoji = null;
      throw error;
    });
  return standardEmoji;
};

// 0 for the name itself, 1 when it starts with the query, 2 when a word in
// it does ("smile" in "sweat_smile"), 3 anywhere; null for no match
const rank = (name: string, query: string): number | null => {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  const at = name.indexOf(query);
  if (at < 0) return null;
  return /[_-]/.test(name[at - 1]) ? 2 : 3;
};

// The best of an emoji's names for the query, shortest on a tie
const bestName = (names: string[], query: string) => {
  let best: { name: string; rank: number } | null = null;
  for (const name of names) {
    const r = rank(name, query);
    if (r === null) continue;
    if (
      !best ||
      r < best.rank ||
      (r === best.rank && name.length < best.name.length)
    ) {
      best = { name, rank: r };
    }
  }
  return best;
};

/**
 * The emoji whose names match the query, best match first: the organization's
 * custom emoji and aliases before standard ones as good, then in the
 * picker's order. Picking an alias inserts what it names (":lgtm:" → 👍).
 */
export const matchEmoji = (
  query: string,
  standard: StandardEmoji[],
  custom: CustomEmojiLike[] = [],
  limit = MAX_EMOJI_SUGGESTIONS
): EmojiSuggestion[] => {
  const q = query.toLowerCase();
  const found: { suggestion: Omit<EmojiSuggestion, "id">; rank: number }[] =
    [];
  custom.forEach((emoji) => {
    const target = emoji.alias_for;
    // An alias of a standard emoji inserts the emoji, one of a custom
    // emoji its ":name:"
    const char = target && !target.startsWith(":") ? target : undefined;
    if (!emoji.url && !char) return;
    const best = bestName([emoji.name], q);
    if (!best) return;
    found.push({
      suggestion: char
        ? { name: emoji.name, insert: char, char }
        : {
            name: emoji.name,
            insert: target ?? `:${emoji.name}:`,
            imageUrl: emoji.url as string,
          },
      rank: best.rank,
    });
  });
  standard.forEach((emoji) => {
    const best = bestName(emoji.names, q);
    if (best) {
      found.push({
        suggestion: { name: best.name, insert: emoji.char, char: emoji.char },
        rank: best.rank,
      });
    }
  });
  // Array sort is stable: custom first, then the picker's order, per rank
  return found
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ suggestion }, id) => ({ ...suggestion, id }));
};

/**
 * What an alias typed as ":+1:", "+1", "👍" or ":shipit:" names: the
 * standard emoji, or ":name:" of one of the organization's (customNames).
 * Null when nothing is called that.
 */
export const aliasTarget = (
  input: string,
  customNames: ReadonlySet<string>,
  standard: StandardEmoji[]
): string | null => {
  const text = input.trim();
  const name = text.replace(/^:/, "").replace(/:$/, "").toLowerCase();
  if (!name) return null;
  if (customNames.has(name)) return `:${name}:`;
  const found = standard.find((emoji) => emoji.names.includes(name));
  if (found) return found.char;
  // An emoji itself; the server checks it is one
  return /[a-z_:]/i.test(text) ? null : text;
};

/** A standard emoji's shortcode, "👍" → "+1", or null when it has none */
export const standardEmojiName = (
  char: string,
  standard: StandardEmoji[]
): string | null =>
  standard.find((emoji) => emoji.char === char)?.names[0] ?? null;

