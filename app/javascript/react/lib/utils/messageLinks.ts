// Links to a single message. A message link is its channel URL, or
// its thread's URL for a reply, with ?message=:id. Opening one loads the
// history around the message, scrolls to it and highlights it briefly.

export const MESSAGE_LINK_PARAM = "message";
export const MESSAGE_HIGHLIGHT_MS = 3000;
// The thread panel and freshly loaded history render after the response, so
// keep looking for the message for a little while
const FIND_INTERVAL_MS = 50;
const FIND_ATTEMPTS = 60;
const HIGHLIGHT_CLASSES = ["bg-yellow-100", "transition-colors"];
// Fired on the linked message's row: a long one is never left folded
// (useCollapsedLongText)
export const EXPAND_LONG_TEXT_EVENT = "parletto:expand-long-text";

export const messagePath = (
  organizationId: number | string,
  channelId: number,
  messageId: number,
  threadRootId?: number | null
) => {
  const channelPath = `/organizations/${organizationId}/channels/${channelId}`;
  const path = threadRootId
    ? `${channelPath}/threads/${threadRootId}`
    : channelPath;
  return `${path}?${MESSAGE_LINK_PARAM}=${messageId}`;
};

export const messageUrl = (
  organizationId: number | string,
  channelId: number,
  messageId: number,
  threadRootId?: number | null
) =>
  `${window.location.origin}${messagePath(organizationId, channelId, messageId, threadRootId)}`;

const MESSAGE_LINK_PATH =
  /^\/organizations\/(\d+)\/channels\/(\d+)(?:\/threads\/\d+)?\/?$/;

// The organization, channel and message of a message link to this server
// (messageUrl), or undefined for any other URL
export const parseMessageUrl = (url: string) => {
  let parsed: URL;
  try {
    parsed = new URL(url, window.location.origin);
  } catch {
    return undefined;
  }
  if (parsed.origin !== window.location.origin) return undefined;
  const match = parsed.pathname.match(MESSAGE_LINK_PATH);
  const messageId = parseMessageLinkParam(
    parsed.searchParams.get(MESSAGE_LINK_PARAM)
  );
  if (!match || !messageId) return undefined;
  return {
    organizationId: Number(match[1]),
    channelId: Number(match[2]),
    messageId,
  };
};

// The ?message= id, or undefined when it is missing or not a number
export const parseMessageLinkParam = (value: string | null) => {
  const id = value ? Number(value) : NaN;
  return Number.isInteger(id) && id > 0 ? id : undefined;
};

// Scrolls the message into view inside `scope` and highlights it for a few
// seconds. Waits for it to render; returns a function that stops waiting (a
// highlight already shown still fades on its own).
export const highlightMessage = (
  messageId: number,
  scope: () => ParentNode | null = () => document
) => {
  let attempts = 0;
  let findTimer: ReturnType<typeof setTimeout> | undefined;

  const find = () => {
    const element = scope()?.querySelector<HTMLElement>(
      `[data-message-id="${messageId}"]`
    );
    if (!element) {
      if (++attempts < FIND_ATTEMPTS) findTimer = setTimeout(find, FIND_INTERVAL_MS);
      return;
    }
    element.dispatchEvent(new Event(EXPAND_LONG_TEXT_EVENT));
    element.scrollIntoView?.({ block: "center" });
    element.classList.add(...HIGHLIGHT_CLASSES);
    element.setAttribute("data-link-highlight", "true");
    setTimeout(() => {
      element.classList.remove(...HIGHLIGHT_CLASSES);
      element.removeAttribute("data-link-highlight");
    }, MESSAGE_HIGHLIGHT_MS);
  };
  find();

  return () => clearTimeout(findTimer);
};

/**
 * Message HTML with links to this server (a message link, say) opening in
 * place, like a path in the app: no target="_blank", whose new tab in the
 * Android and iOS apps is a browser without the session. Returns the HTML
 * unchanged when it has none.
 */
export const openOwnLinksInPlace = (html: string): string => {
  const origin = window.location.origin;
  if (!html || !html.includes(origin)) return html;

  const template = document.createElement("template");
  template.innerHTML = html;
  let changed = false;
  template.content
    .querySelectorAll<HTMLAnchorElement>("a[href][target]")
    .forEach((link) => {
      let url: URL;
      try {
        url = new URL(link.getAttribute("href")!);
      } catch {
        return;
      }
      if (url.origin !== origin) return;
      // Attachments (downloads) keep their new tab
      if (link.closest("figure, .attachment")) return;
      link.setAttribute("href", `${url.pathname}${url.search}${url.hash}`);
      link.removeAttribute("target");
      link.removeAttribute("rel");
      changed = true;
    });
  return changed ? template.innerHTML : html;
};
