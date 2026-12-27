/**
 * The message search box understands `in:<channel>` and `from:<name>`,
 * and `in:@<name>`, `before:`/`after:`/`on:<YYYY-MM-DD>`, `during:<YYYY-MM>`
 * or `during:<YYYY>`, `is:thread`, and `has:link`, `has:file`, `has:image`,
 * `has:pin` and `has:reaction`. The server parses them (Message::SearchQuery)
 * and returns what it found; the client only builds and removes those tokens
 * in the box.
 */
export type SearchFilterKey = "in" | "from" | "before" | "after" | "on" | "during" | "is" | "has";

/** What has: takes; any other has: value is text. */
export type SearchHasValue = "link" | "file" | "image" | "pin" | "reaction";

const HAS_VALUES: SearchHasValue[] = ["link", "file", "image", "pin", "reaction"];

/** Opens the sidebar search with this text; MessageSearch listens. */
export const OPEN_MESSAGE_SEARCH_EVENT = "parletto:open-message-search";

export interface OpenMessageSearchDetail {
  query: string;
}

export function openMessageSearch(query: string): void {
  window.dispatchEvent(
    new CustomEvent<OpenMessageSearchDetail>(OPEN_MESSAGE_SEARCH_EVENT, {
      detail: { query },
    })
  );
}

const quoted = (name: string) => (/\s/.test(name) ? `"${name}"` : name);

/** `in:#general `, or `in:#"release planning" ` for a name with spaces. */
export function searchInChannelQuery(channelName: string): string {
  return `in:#${quoted(channelName.trim())} `;
}

/**
 * What the search opened from a channel header starts with: `in:#<channel> `,
 * or `in:@<person> ` in a DM with one other person. A group DM gets none, as
 * `in:@` names one person and would match every DM with them.
 */
export function searchInConversationQuery(channel: {
  name: string;
  kind: string;
  members?: Array<{ name: string }>;
}): string {
  if (channel.kind !== "direct_message") return searchInChannelQuery(channel.name);
  const name = channel.members?.length === 1 ? channel.members[0].name.trim() : "";
  return name ? `in:@${quoted(name)} ` : "";
}

// Same token shape as the server: at the start or after a space, a value in
// quotes (optionally after # or @) or up to the next space. has: only ever
// means one of HAS_VALUES (or just the one given), and is: only is:thread;
// any other has: or is: is text.
const filterToken = (key: SearchFilterKey, hasValue?: SearchHasValue) => {
  const values = key === "is" ? "thread" : (hasValue ? [hasValue] : HAS_VALUES).join("|");
  const value =
    key === "has" || key === "is" ? `(?:(?:${values})|"(?:${values})")` : '(?:[#@]?"[^"]*"|\\S+)';
  return new RegExp(`(^|\\s)${key}:${value}(?=\\s|$)`, "gi");
};

/**
 * The query with every `key:` token taken out, spaces tidied. For has:,
 * `hasValue` takes out only that one (has:file leaves has:image).
 */
export function removeSearchFilter(query: string, key: SearchFilterKey, hasValue?: SearchHasValue): string {
  return query.replace(filterToken(key, hasValue), "$1").trim().replace(/\s+/g, " ");
}
