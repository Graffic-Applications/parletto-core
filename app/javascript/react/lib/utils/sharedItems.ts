// What another app shared to Parletto (PCORE-688). The share target's POST
// (SharesController) stores the files as pending uploads and leaves the items
// in this tab's sessionStorage; the "Share to…" screen shows them and, once a
// conversation is picked, marks it, and that conversation's composer takes
// them in, unsent.

const STORAGE_KEY = "parletto:share";

export interface SharedFile {
  blob_id: number;
  sgid: string;
  filename: string;
  url: string | null;
  content_type: string;
  byte_size: number;
}

export interface SharedItems {
  organization_id?: number;
  title: string | null;
  text: string | null;
  url: string | null;
  files: SharedFile[];
  /** Files that weren't kept (too large, too many, failed) */
  errors: string[];
  /** Shared while signed out: files can't be kept without an organization */
  dropped_files?: number;
  /** The conversation picked on the "Share to…" screen */
  channel_id?: number;
}

export function readSharedItems(): SharedItems | null {
  try {
    const value = window.sessionStorage.getItem(STORAGE_KEY);
    if (!value) return null;
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      ...parsed,
      files: Array.isArray(parsed.files) ? parsed.files : [],
      errors: Array.isArray(parsed.errors) ? parsed.errors : [],
    } as SharedItems;
  } catch {
    return null;
  }
}

function writeSharedItems(items: SharedItems): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

export function clearSharedItems(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/** Send the items to this conversation's composer. */
export function pickSharedItemsChannel(channelId: number): void {
  const items = readSharedItems();
  if (items) writeSharedItems({ ...items, channel_id: channelId });
}

/** The items picked for this conversation, removed from storage. */
export function takeSharedItemsFor(channelId: number): SharedItems | null {
  const items = readSharedItems();
  if (!items || items.channel_id !== channelId) return null;
  clearSharedItems();
  return items;
}

/**
 * The composer's text for a share: title, text and link, each once. Apps
 * often repeat the link inside the text, or the title as the text.
 */
export function sharedText(items: SharedItems): string {
  const parts: string[] = [];
  const add = (value: string | null | undefined) => {
    const trimmed = value?.trim();
    if (!trimmed) return;
    if (parts.some((part) => part.includes(trimmed))) return;
    parts.push(trimmed);
  };
  // The text first: it usually says the most
  add(items.text);
  if (items.title && !items.text) add(items.title);
  add(items.url);
  return parts.join("\n");
}

export function hasSharedContent(items: SharedItems | null): boolean {
  return !!items && (items.files.length > 0 || sharedText(items) !== "");
}
