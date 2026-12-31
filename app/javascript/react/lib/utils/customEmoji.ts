// Custom emoji. Messages keep :name: as text and reactions store
// ":name:"; these swap in the organization's image when it has an emoji by
// that name, or the emoji an alias names. Unknown names, including deleted
// emoji, stay as text.

// Image URL by emoji name, an alias of a custom emoji's included
export type CustomEmojiMap = ReadonlyMap<string, string>;
// The emoji by alias name, for aliases of standard emoji: "lgtm" → "👍"
export type StandardAliasMap = ReadonlyMap<string, string>;

const NO_ALIASES: StandardAliasMap = new Map();

const NAME_IN_TEXT = /:([a-z0-9_-]+):/g;
const REACTION = /^:([a-z0-9_-]+):$/;

// Text inside these is shown as typed
const SKIPPED_ELEMENTS = new Set(["CODE", "PRE", "SCRIPT", "STYLE"]);

export const CUSTOM_EMOJI_CLASS = "custom-emoji";

// The name in a reaction emoji like ":shipit:", or null for a plain emoji
export const customEmojiName = (emoji: string): string | null =>
  REACTION.exec(emoji)?.[1] ?? null;

interface CustomEmojiLike {
  name: string;
  url?: string | null;
  alias_for?: string | null;
}

/**
 * The lookups for :name:, from the organization's emoji list: image URLs by
 * name (an alias of a custom emoji has that emoji's URL) and the standard
 * emoji of the other aliases. An emoji whose image is missing is left out.
 */
export const customEmojiLookups = (
  emojis: readonly CustomEmojiLike[]
): { byName: CustomEmojiMap; standardAliases: StandardAliasMap } => {
  const byName = new Map<string, string>();
  const standardAliases = new Map<string, string>();
  emojis.forEach((emoji) => {
    const target = emoji.alias_for;
    if (target && !customEmojiName(target)) {
      standardAliases.set(emoji.name, target);
    } else if (emoji.url) {
      byName.set(emoji.name, emoji.url);
    }
  });
  return { byName, standardAliases };
};

export const customEmojiImage = (
  name: string,
  url: string,
  doc: Document = document
): HTMLImageElement => {
  const img = doc.createElement("img");
  img.src = url;
  img.alt = `:${name}:`;
  img.title = `:${name}:`;
  img.className = CUSTOM_EMOJI_CLASS;
  img.setAttribute("data-custom-emoji", name);
  img.draggable = false;
  return img;
};

const replaceInTextNode = (
  node: Text,
  emojis: CustomEmojiMap,
  standardAliases: StandardAliasMap
) => {
  const text = node.data;
  NAME_IN_TEXT.lastIndex = 0;
  let match: RegExpExecArray | null;
  let last = 0;
  let fragment: DocumentFragment | null = null;
  const doc = node.ownerDocument;

  while ((match = NAME_IN_TEXT.exec(text))) {
    const url = emojis.get(match[1]);
    const char = url ? undefined : standardAliases.get(match[1]);
    if (!url && !char) {
      // Let the closing colon start the next name, as in ":nope:shipit:"
      NAME_IN_TEXT.lastIndex = match.index + match[0].length - 1;
      continue;
    }
    fragment ??= doc.createDocumentFragment();
    if (match.index > last) {
      fragment.appendChild(doc.createTextNode(text.slice(last, match.index)));
    }
    fragment.appendChild(
      url ? customEmojiImage(match[1], url, doc) : doc.createTextNode(char!)
    );
    last = match.index + match[0].length;
  }

  if (!fragment) return;
  if (last < text.length) {
    fragment.appendChild(doc.createTextNode(text.slice(last)));
  }
  node.replaceWith(fragment);
};

/**
 * Message HTML with each :name: of a known custom emoji replaced by its
 * image, and each alias of a standard emoji by the emoji (":lgtm:" → 👍).
 * Only text is touched, never attributes, and the alt text is set as text,
 * so names can't inject markup. Returns the HTML unchanged when there is
 * nothing to replace.
 */
export const renderCustomEmoji = (
  html: string,
  emojis: CustomEmojiMap,
  standardAliases: StandardAliasMap = NO_ALIASES
): string => {
  if (
    !html ||
    (emojis.size === 0 && standardAliases.size === 0) ||
    !html.includes(":")
  ) {
    return html;
  }

  const template = document.createElement("template");
  template.innerHTML = html;
  const walker = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_TEXT,
    {
      acceptNode: (node) => {
        for (let el = node.parentElement; el; el = el.parentElement) {
          if (SKIPPED_ELEMENTS.has(el.tagName)) return NodeFilter.FILTER_REJECT;
        }
        return node.nodeValue?.includes(":")
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    }
  );

  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  if (nodes.length === 0) return html;

  nodes.forEach((node) => replaceInTextNode(node, emojis, standardAliases));
  return template.innerHTML;
};
