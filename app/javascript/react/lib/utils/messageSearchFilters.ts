/**
 * The message search box understands `in:<channel>` and `from:<name>`
 * (PCORE-200), and `in:@<name>`, `before:`/`after:<YYYY-MM-DD>` and
 * `has:link` (PCORE-205). The server parses them (Message::SearchQuery) and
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

/** `in:general `, or `in:"release planning" ` for a name with spaces. */
export function searchInChannelQuery(channelName: string): string {
  const name = channelName.trim();
  return /\s/.test(name) ? `in:"${name}" ` : `in:${name} `;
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
