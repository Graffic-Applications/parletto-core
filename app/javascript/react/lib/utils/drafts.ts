// Unsent composer drafts, kept per channel and thread in localStorage (GH #15,
// PCORE-22), so they stay on this device. The Drafts page and the sidebar's
// pencil list them (PCORE-227).
//
// A key is `draft:<user>:<org>:<scope>:<id>`. Its value is JSON with the
// html, when it was saved and, for a thread, its channel (the key only has the
// root message). Values written before PCORE-227 are the bare html and stay
// readable, without a time or a thread's channel.
//
// The user is in the key so a shared browser never shows one person's drafts
// to the next, and sign-out removes the user's drafts (PCORE-236). Keys from
// before that (`draft:<org>:<scope>:<id>`) can't be told apart by user, so
// they are dropped.

export type DraftScope = "channel" | "thread";

/** Fired on window whenever this tab writes or removes a draft. */
export const DRAFTS_CHANGED_EVENT = "parletto:drafts-changed";

const KEY_PATTERN = /^draft:(\d+):(\d+):(channel|thread):(\d+)$/;
const LEGACY_KEY_PATTERN = /^draft:\d+:(channel|thread):\d+$/;

export interface StoredDraft {
  html: string;
  savedAt: string | null;
  channelId: number | null;
}

export interface Draft extends StoredDraft {
  key: string;
  userId: number;
  organizationId: number;
  scope: DraftScope;
  /** The channel id for a channel draft, the root message id for a thread */
  id: number;
}

/** localStorage key for a composer draft, e.g. `draft:5:3:channel:42`. */
export function draftKey(
  userId: number,
  organizationId: number,
  scope: DraftScope,
  id: number
): string {
  return `draft:${userId}:${organizationId}:${scope}:${id}`;
}

export function parseDraftKey(
  key: string
): Pick<Draft, "userId" | "organizationId" | "scope" | "id"> | null {
  const match = KEY_PATTERN.exec(key);
  if (!match) return null;
  return {
    userId: Number(match[1]),
    organizationId: Number(match[2]),
    scope: match[3] as DraftScope,
    id: Number(match[4]),
  };
}

/** Read a stored value, old (bare html) or new (JSON). */
export function parseDraftValue(value: string | null): StoredDraft | null {
  if (!value) return null;
  if (value.startsWith("{")) {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed.html === "string") {
        return {
          html: parsed.html,
          savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : null,
          channelId:
            typeof parsed.channelId === "number" ? parsed.channelId : null,
        };
      }
    } catch {
      // Not JSON after all: an old draft
    }
  }
  return { html: value, savedAt: null, channelId: null };
}

function readStored(key: string): StoredDraft | null {
  try {
    return parseDraftValue(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

/** The draft's html, or null when there is none. */
export function readDraft(key: string): string | null {
  return readStored(key)?.html || null;
}

/**
 * Store `html` under `key`, or remove the key when there is nothing left to
 * keep. Storage failures (private mode, quota) are ignored: drafts are a
 * convenience, never a reason to break the composer.
 */
export function writeDraft(
  key: string,
  html: string,
  channelId?: number | null
): void {
  try {
    const current = window.localStorage.getItem(key);
    if (html) {
      // Unchanged (an old draft is rewritten once, to get a time)
      const stored = parseDraftValue(current);
      if (
        stored?.html === html &&
        stored.savedAt &&
        stored.channelId === (channelId ?? null)
      ) {
        return;
      }
      const value: StoredDraft = {
        html,
        savedAt: new Date().toISOString(),
        channelId: channelId ?? null,
      };
      window.localStorage.setItem(key, JSON.stringify(value));
    } else {
      if (current === null) return;
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
    return;
  }
  window.dispatchEvent(new CustomEvent(DRAFTS_CHANGED_EVENT, { detail: key }));
}

export function discardDraft(key: string): void {
  writeDraft(key, "");
}

/** The draft's text on one line, for previews. */
export function draftText(html: string): string {
  const wrapper = document.createElement("div");
  // Block elements would otherwise run their words together
  wrapper.innerHTML = html.replace(/<br\s*\/?>|<\/(div|p|li|h\d|pre|blockquote)>/gi, "$& ");
  return (wrapper.textContent ?? "").replace(/\s+/g, " ").trim();
}

/**
 * The user's drafts in the organization on this device, newest first (drafts
 * from before saved times were kept go last).
 */
export function listDrafts(userId: number, organizationId: number): Draft[] {
  const drafts: Draft[] = [];
  try {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key) continue;
      const parsed = parseDraftKey(key);
      if (
        !parsed ||
        parsed.userId !== userId ||
        parsed.organizationId !== organizationId
      ) {
        continue;
      }
      const stored = readStored(key);
      if (!stored?.html) continue;
      drafts.push({
        ...stored,
        ...parsed,
        key,
        channelId: parsed.scope === "channel" ? parsed.id : stored.channelId,
      });
    }
  } catch {
    return [];
  }
  return drafts.sort((a, b) =>
    (b.savedAt ?? "").localeCompare(a.savedAt ?? "")
  );
}

/** Remove the localStorage keys `matches` picks; storage errors are ignored. */
function removeDraftKeys(matches: (key: string) => boolean): void {
  let removed = false;
  try {
    const storage = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && matches(key)) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
    removed = keys.length > 0;
  } catch {
    // Ignore storage errors
  }
  if (removed) window.dispatchEvent(new CustomEvent(DRAFTS_CHANGED_EVENT));
}

/** Remove all of the user's drafts on this device, in every organization. */
export function clearUserDrafts(userId: number): void {
  removeDraftKeys((key) => parseDraftKey(key)?.userId === userId);
}

/** Remove drafts saved before keys had a user: their owner is unknown. */
export function dropLegacyDrafts(): void {
  removeDraftKeys((key) => LEGACY_KEY_PATTERN.test(key));
}
