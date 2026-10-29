// Notification keywords (PCORE-253): the viewer's keywords are marked in the
// messages they read. Whole words regardless of case, as the server matches
// them (NotificationKeyword.pattern_for).

// Text inside these is left alone: code as typed, links and @mention chips
// keep their own look
const SKIPPED_ELEMENTS = new Set(["CODE", "PRE", "SCRIPT", "STYLE", "A", "MARK"]);
const SKIPPED_CLASS = "mention";

export const KEYWORD_HIGHLIGHT_CLASS = "keyword-highlight";

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Letters, digits and underscores make up a word
const WORD_CHAR = "[\\p{L}\\p{N}_]";

export const keywordPattern = (keywords: readonly string[]): RegExp | null => {
  const words = keywords.map((k) => k.trim()).filter(Boolean);
  if (words.length === 0) return null;
  // Longest first, so "on call" wins over "on"
  const alternatives = [...words]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join("|");
  return new RegExp(
    `(?<!${WORD_CHAR})(?:${alternatives})(?!${WORD_CHAR})`,
    "giu"
  );
};

const isSkipped = (node: Node): boolean => {
  for (let el = node.parentElement; el; el = el.parentElement) {
    if (SKIPPED_ELEMENTS.has(el.tagName)) return true;
    if (el.classList.contains(SKIPPED_CLASS)) return true;
  }
  return false;
};

const markInTextNode = (node: Text, pattern: RegExp) => {
  const text = node.data;
  const doc = node.ownerDocument;
  pattern.lastIndex = 0;
  let match: RegExpExecArray | null;
  let last = 0;
  let fragment: DocumentFragment | null = null;

  while ((match = pattern.exec(text))) {
    fragment ??= doc.createDocumentFragment();
    if (match.index > last) {
      fragment.appendChild(doc.createTextNode(text.slice(last, match.index)));
    }
    const mark = doc.createElement("mark");
    mark.className = KEYWORD_HIGHLIGHT_CLASS;
    mark.textContent = match[0];
    fragment.appendChild(mark);
    last = match.index + match[0].length;
  }

  if (!fragment) return;
  if (last < text.length) {
    fragment.appendChild(doc.createTextNode(text.slice(last)));
  }
  node.replaceWith(fragment);
};

/**
 * Message HTML with each of the keywords wrapped in
 * <mark class="keyword-highlight">. Only text is touched, never attributes.
 * Returns the HTML unchanged when there is nothing to mark.
 */
export const highlightKeywords = (
  html: string,
  keywords: readonly string[] | null | undefined
): string => {
  if (!html || !keywords || keywords.length === 0) return html;
  const pattern = keywordPattern(keywords);
  if (!pattern) return html;

  const template = document.createElement("template");
  template.innerHTML = html;
  const walker = document.createTreeWalker(
    template.content,
    NodeFilter.SHOW_TEXT
  );

  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    pattern.lastIndex = 0;
    if (!isSkipped(node) && pattern.test(node.data)) nodes.push(node);
  }
  if (nodes.length === 0) return html;

  nodes.forEach((node) => markInTextNode(node, pattern));
  return template.innerHTML;
};
