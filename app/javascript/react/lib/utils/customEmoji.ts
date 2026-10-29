// Custom emoji (PCORE-239). Messages keep :name: as text and reactions store
// ":name:"; these swap in the organization's image when it has an emoji by
// that name. Unknown names, including deleted emoji, stay as text.

// Image URL by emoji name
export type CustomEmojiMap = ReadonlyMap<string, string>;

const NAME_IN_TEXT = /:([a-z0-9_-]+):/g;
const REACTION = /^:([a-z0-9_-]+):$/;

// Text inside these is shown as typed
const SKIPPED_ELEMENTS = new Set(["CODE", "PRE", "SCRIPT", "STYLE"]);

export const CUSTOM_EMOJI_CLASS = "custom-emoji";

// The name in a reaction emoji like ":shipit:", or null for a plain emoji
export const customEmojiName = (emoji: string): string | null =>
  REACTION.exec(emoji)?.[1] ?? null;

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

const replaceInTextNode = (node: Text, emojis: CustomEmojiMap) => {
  const text = node.data;
  NAME_IN_TEXT.lastIndex = 0;
  let match: RegExpExecArray | null;
  let last = 0;
  let fragment: DocumentFragment | null = null;
  const doc = node.ownerDocument;

  while ((match = NAME_IN_TEXT.exec(text))) {
    const url = emojis.get(match[1]);
    if (!url) {
      // Let the closing colon start the next name, as in ":nope:shipit:"
      NAME_IN_TEXT.lastIndex = match.index + match[0].length - 1;
      continue;
    }
    fragment ??= doc.createDocumentFragment();
    if (match.index > last) {
      fragment.appendChild(doc.createTextNode(text.slice(last, match.index)));
    }
    fragment.appendChild(customEmojiImage(match[1], url, doc));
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
 * image. Only text is touched, never attributes, and the alt text is set as
 * text, so names can't inject markup. Returns the HTML unchanged when there
 * is nothing to replace.
 */
export const renderCustomEmoji = (
  html: string,
  emojis: CustomEmojiMap
): string => {
  if (!html || emojis.size === 0 || !html.includes(":")) return html;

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

  nodes.forEach((node) => replaceInTextNode(node, emojis));
  return template.innerHTML;
};
