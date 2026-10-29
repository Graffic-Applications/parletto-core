// Channel bookmarks (PCORE-246) only link to http and https URLs. The server
// refuses anything else; the bar checks again before rendering a link, so a
// javascript: or data: URL is never clickable.

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

// True for an absolute http(s) URL with a host
export const isSafeBookmarkUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.hostname !== ""
    );
  } catch {
    return false;
  }
};

// What the user typed, as a URL to store: "example.com/doc" gets https://
// in front. Null when it can't be an http(s) link.
export const normalizeBookmarkUrl = (input: string): string | null => {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const candidate =
    HAS_SCHEME.test(trimmed) && !/^[^/:]+:\d/.test(trimmed)
      ? trimmed
      : `https://${trimmed.replace(/^\/\//, "")}`;
  return isSafeBookmarkUrl(candidate) ? candidate : null;
};

// The host, for a title when none is given
export const bookmarkHost = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
