// Links to a single message (PCORE-127). A message link is its channel URL, or
// its thread's URL for a reply, with ?message=:id. Opening one loads the
// history around the message, scrolls to it and highlights it briefly.

export const MESSAGE_LINK_PARAM = "message";
export const MESSAGE_HIGHLIGHT_MS = 3000;
// The thread panel and freshly loaded history render after the response, so
// keep looking for the message for a little while
const FIND_INTERVAL_MS = 50;
const FIND_ATTEMPTS = 60;
const HIGHLIGHT_CLASSES = ["bg-yellow-100", "transition-colors"];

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
