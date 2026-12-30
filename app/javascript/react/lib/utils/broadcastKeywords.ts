// @channel and @here, as the server finds them (MentionParserService):
// typed as text, or picked from the suggestions as a mention chip named
// after the keyword. Code and code blocks don't count here, so a message
// quoting "@channel" in code doesn't ask before it is sent.

export type BroadcastKeyword = "channel" | "here";

// MentionParserService::KEYWORD_PATTERN
const KEYWORD_PATTERN = /(?<![\w@.])@(channel|here)(?![\w-])/gi;

const CHIP_SELECTOR = [
  '[data-trix-content-type="text/x-mention"]',
  'action-text-attachment[content-type="text/x-mention"]',
  "span.mention",
].join(", ");

// Separate lines, like the server's plain text: "a<div>@channel</div>" is
// "a\n@channel", which matches
const BLOCK_TAGS = new Set([
  "DIV", "P", "LI", "UL", "OL", "H1", "H2", "H3", "BLOCKQUOTE", "FIGURE", "BR",
]);

const chipName = (chip: Element): string => {
  const content = chip.getAttribute("content");
  if (content && chip.tagName === "ACTION-TEXT-ATTACHMENT") {
    const html = new DOMParser().parseFromString(content, "text/html");
    return (html.body.textContent ?? "").trim();
  }
  // Trix's figure for a chip ends in an empty caption
  return (chip.querySelector(".mention")?.textContent ?? chip.textContent ?? "").trim();
};

/**
 * The keywords in the message's HTML, @channel first when it has both
 * (it notifies more people), or null.
 */
export function findBroadcastKeyword(html: string): BroadcastKeyword | null {
  if (!html || !html.includes("@")) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const found = new Set<BroadcastKeyword>();
  let text = "";

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? "";
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.matches(CHIP_SELECTOR)) {
      const name = chipName(node).toLowerCase();
      if (name === "@channel" || name === "@here") {
        found.add(name.slice(1) as BroadcastKeyword);
      }
      text += " ";
      return;
    }
    if (node.tagName === "CODE" || node.tagName === "PRE") {
      text += " ";
      return;
    }
    node.childNodes.forEach(walk);
    if (BLOCK_TAGS.has(node.tagName)) text += "\n";
  };
  walk(doc.body);

  for (const match of text.matchAll(KEYWORD_PATTERN)) {
    found.add(match[1].toLowerCase() as BroadcastKeyword);
  }
  if (found.has("channel")) return "channel";
  return found.has("here") ? "here" : null;
}

// More members than this and a keyword asks first, as in Slack
export const BROADCAST_CONFIRM_MIN_MEMBERS = 5;

export interface BroadcastChannel {
  name: string;
  kind: string;
  member_count?: number;
}

/**
 * What the message would notify, when it should ask first: a keyword in a
 * channel of more than five (DMs have no keywords), and on an edit, only
 * one the message didn't already have (the server notifies each person
 * once). Null when it just sends.
 */
export function broadcastToConfirm(
  channel: BroadcastChannel | null | undefined,
  html: string,
  previousHtml?: string
): BroadcastKeyword | null {
  if (!channel || channel.kind === "direct_message" || channel.kind === "dm") {
    return null;
  }
  const count = channel.member_count;
  if (count === undefined || count <= BROADCAST_CONFIRM_MIN_MEMBERS) return null;
  const keyword = findBroadcastKeyword(html);
  if (!keyword || previousHtml === undefined) return keyword;
  const before = findBroadcastKeyword(previousHtml);
  // @here then @channel reaches more people; @channel then @here no one new
  return before === "channel" || before === keyword ? null : keyword;
}
