// Unsent composer drafts, kept per channel and thread in localStorage (GH #15,
// PCORE-22), so they stay on this device. The Drafts page and the sidebar's
// pencil list them (PCORE-227).
//
// A key is `draft:<org>:<scope>:<id>`. Its value is JSON with the html, when
// it was saved and, for a thread, its channel (the key only has the root
// message). Drafts written before PCORE-227 are the bare html and stay
// readable, without a time or a thread's channel.

export type DraftScope = "channel" | "thread";

/** Fired on window whenever this tab writes or removes a draft. */
export const DRAFTS_CHANGED_EVENT = "parletto:drafts-changed";

const KEY_PATTERN = /^draft:(\d+):(channel|thread):(\d+)$/;

export interface StoredDraft {
  html: string;
  savedAt: string | null;
  channelId: number | null;
}

export interface Draft extends StoredDraft {
  key: string;
  organizationId: number;
  scope: DraftScope;
  /** The channel id for a channel draft, the root message id for a thread */
  id: number;
}

/** localStorage key for a composer draft, e.g. `draft:3:channel:42`. */
export function draftKey(
  organizationId: number,
  scope: DraftScope,
  id: number
): string {
  return `draft:${organizationId}:${scope}:${id}`;
}

export function parseDraftKey(
  key: string
): Pick<Draft, "organizationId" | "scope" | "id"> | null {
  const match = KEY_PATTERN.exec(key);
  if (!match) return null;
  return {
    organizationId: Number(match[1]),
    scope: match[2] as DraftScope,
    id: Number(match[3]),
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
 * Every draft of the organization on this device, newest first (drafts from
 * before saved times were kept go last).
 */
export function listDrafts(organizationId: number): Draft[] {
  const drafts: Draft[] = [];
  try {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key) continue;
      const parsed = parseDraftKey(key);
      if (!parsed || parsed.organizationId !== organizationId) continue;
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
