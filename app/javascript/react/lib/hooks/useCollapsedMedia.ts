import { useCallback, useState, useSyncExternalStore } from "react";

/**
 * Which messages' images, video and link preview the reader has hidden, as
 * Slack's collapse chevron (PCORE-903): kept per user and organization in
 * localStorage, so it stays on the device, as the sidebar's view settings do
 * (useSidebarPreferences). Only the most recent COLLAPSED_MEDIA_LIMIT
 * messages are remembered; hiding one more forgets the oldest.
 */

export const COLLAPSED_MEDIA_LIMIT = 2000;

/** localStorage key, e.g. `parletto:collapsed-media:5:3`: a JSON array of ids. */
export const collapsedMediaStorageKey = (
  userId: number | string,
  organizationId: number | string
) => `parletto:collapsed-media:${userId}:${organizationId}`;

// Fired on window when this tab changes it
const CHANGE_EVENT = "parletto:collapsed-media-change";

const read = (key: string | null): string | null => {
  if (!key) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const parseIds = (raw: string | null): number[] => {
  try {
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is number => typeof id === "number")
      : [];
  } catch {
    return [];
  }
};

// Every message in a channel asks, so the list is parsed once per change
let cachedRaw: string | null = null;
let cachedIds = new Set<number>();
const idsOf = (raw: string | null): Set<number> => {
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedIds = new Set(parseIds(raw));
  }
  return cachedIds;
};

// They change from this tab (our event) or another one (storage)
const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
};

const write = (key: string, messageId: number, collapsed: boolean) => {
  const ids = parseIds(read(key)).filter((id) => id !== messageId);
  if (collapsed) ids.push(messageId);
  try {
    if (ids.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(
        key,
        JSON.stringify(ids.slice(-COLLAPSED_MEDIA_LIMIT))
      );
    }
  } catch {
    // Storage full or blocked: it stays hidden until a reload
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
};

// /collapse and /expand (PCORE-933): every message of a conversation at
// once, for this session only. A message toggled since keeps its own state.
const conversations = new Map<
  number,
  { collapsed: boolean; toggled: Set<number> }
>();

/** /collapse or /expand: hides or shows the media of a whole conversation */
export function setConversationMediaCollapsed(
  channelId: number,
  collapsed: boolean
) {
  conversations.set(channelId, { collapsed, toggled: new Set() });
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// The conversation's /collapse or /expand, unless the message was toggled
// since; null when its own (stored) state holds
const conversationState = (
  channelId: number | undefined,
  messageId: number
): boolean | null => {
  const conversation =
    channelId != null ? conversations.get(channelId) : undefined;
  if (!conversation || conversation.toggled.has(messageId)) return null;
  return conversation.collapsed;
};

/**
 * Whether this message's media is hidden, and a toggle. Without a user and
 * organization (a test, say) it holds for this mount only.
 */
export function useCollapsedMedia(
  userId: number | undefined,
  organizationId: number | undefined,
  messageId: number,
  channelId?: number
): { collapsed: boolean; toggle: () => void } {
  const key =
    userId != null && organizationId != null
      ? collapsedMediaStorageKey(userId, organizationId)
      : null;
  const stored = useSyncExternalStore(subscribe, () =>
    idsOf(read(key)).has(messageId)
  );
  const conversation = useSyncExternalStore(subscribe, () =>
    conversationState(channelId, messageId)
  );
  const [local, setLocal] = useState(false);
  const own = key ? stored : local;
  const collapsed = conversation ?? own;

  const toggle = useCallback(() => {
    const next = !collapsed;
    if (channelId != null) conversations.get(channelId)?.toggled.add(messageId);
    if (key) {
      write(key, messageId, next);
    } else {
      setLocal(next);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    }
  }, [key, messageId, channelId, collapsed]);

  return { collapsed, toggle };
}
