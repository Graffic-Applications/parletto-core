/**
 * The message search box understands `in:<channel>` and `from:<name>`,
 * and `in:@<name>`, `before:`/`after:<YYYY-MM-DD>` and
 * `has:link`. The server parses them (Message::SearchQuery) and
 * returns what it found; the client only builds and removes those tokens in
 * the box.
 */
export type SearchFilterKey = "in" | "from" | "before" | "after" | "has";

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
// means has:link; any other has: is text.
const filterToken = (key: SearchFilterKey) => {
  const value = key === "has" ? '(?:link|"link")' : '(?:[#@]?"[^"]*"|\\S+)';
  return new RegExp(`(^|\\s)${key}:${value}(?=\\s|$)`, "gi");
};

/** The query with every `key:` token taken out, spaces tidied. */
export function removeSearchFilter(query: string, key: SearchFilterKey): string {
  return query.replace(filterToken(key), "$1").trim().replace(/\s+/g, " ");
}
