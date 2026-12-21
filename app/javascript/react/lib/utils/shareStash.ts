// What another app shared to the installed web app, as the service worker
// (public/service-worker.js) kept it: the share target's POST /share never
// reaches the server. In the Android app the share comes from the app
// itself instead (mobile/…/NativeShare.java), which copies it to its cache
// and serves it on this origin at /__native-share/. The "Share to…" screen
// uploads the files here, through the composer's own upload
// (POST /organizations/:id/files, with the page's CSRF token), and keeps the
// result as SharedItems for the composer.

import api, { ApiError } from "../api";
import {
  ATTACHMENT_TOO_LARGE_ERROR,
  MAX_ATTACHMENT_SIZE,
} from "./attachmentLimits";
import { inNativeShell } from "./nativeShell";
import type { SharedFile, SharedItems } from "./sharedItems";

const SHARE_CACHE = "parletto-share";
const META_KEY = "/__share/meta";
const SERVICE_WORKER_URL = "/service-worker.js";
// Served by the Android app, never by the server (NativeShare.java)
const NATIVE_SHARE = "/__native-share";
const NATIVE_META = `${NATIVE_SHARE}/meta`;
const NATIVE_FILES = `${NATIVE_SHARE}/files/`;

// As a message (Api::V1::MessagesController::MAX_FILES_PER_MESSAGE)
export const MAX_SHARED_FILES = 10;

interface StashedFile {
  name: string;
  type: string;
  size: number;
  /** Where its bytes are in the cache; null when it was too large or too many */
  key: string | null;
}

interface StashMeta {
  title: string | null;
  text: string | null;
  url: string | null;
  files: StashedFile[];
}

const cachesAvailable = () =>
  typeof window !== "undefined" && "caches" in window;

/**
 * The installed web app is where the system share sheet offers Parletto, and
 * the share only reaches the service worker once it is registered. Push
 * registers the same worker; this covers people who never turned push on.
 */
export function registerShareServiceWorker(): void {
  if (
    typeof window === "undefined" ||
    window.isSecureContext !== true ||
    !("serviceWorker" in navigator) ||
    !window.matchMedia?.("(display-mode: standalone)").matches
  ) {
    return;
  }
  navigator.serviceWorker.register(SERVICE_WORKER_URL).catch(() => {
    // No share target on this device, nothing else depends on it
  });
}

interface Stash {
  meta: StashMeta;
  /** A file's bytes by its key, or null when they are gone */
  read: (key: string) => Promise<Blob | null>;
  clear: () => Promise<void>;
}

const withFiles = (meta: StashMeta): StashMeta => ({
  ...meta,
  files: meta.files ?? [],
});

/**
 * The share the Android app keeps. Another shell (iOS) or an app build from
 * before it gets the server's 404 here, so the service worker's is next.
 */
async function readNativeStash(): Promise<Stash | null> {
  if (typeof fetch === "undefined" || !inNativeShell()) return null;
  try {
    const response = await fetch(NATIVE_META, {
      cache: "no-store",
      credentials: "same-origin",
    });
    if (
      !response.ok ||
      !response.headers.get("Content-Type")?.includes("application/json")
    ) {
      return null;
    }
    const meta = withFiles((await response.json()) as StashMeta);
    return {
      meta,
      read: async (key) => {
        if (!key.startsWith(NATIVE_FILES)) return null;
        const file = await fetch(key, { cache: "no-store" });
        return file.ok ? file.blob() : null;
      },
      clear: async () => {
        try {
          await fetch(NATIVE_SHARE, { method: "DELETE" });
        } catch {
          // The app replaces it with the next share
        }
      },
    };
  } catch {
    return null;
  }
}

async function readCacheStash(): Promise<Stash | null> {
  if (!cachesAvailable()) return null;
  try {
    if (!(await window.caches.has(SHARE_CACHE))) return null;
    const cache = await window.caches.open(SHARE_CACHE);
    const response = await cache.match(META_KEY);
    if (!response) return null;
    const meta = withFiles((await response.json()) as StashMeta);
    return {
      meta,
      read: async (key) => {
        const file = await cache.match(key);
        return file ? file.blob() : null;
      },
      clear: clearCacheStash,
    };
  } catch {
    return null;
  }
}

async function clearCacheStash(): Promise<void> {
  if (!cachesAvailable()) return;
  try {
    await window.caches.delete(SHARE_CACHE);
  } catch {
    // Ignore storage errors
  }
}

const readStash = async (): Promise<Stash | null> =>
  (await readNativeStash()) ?? (await readCacheStash());

const errorText = (error: unknown) => {
  if (error instanceof ApiError && error.errors) {
    return Array.isArray(error.errors)
      ? error.errors.join(", ")
      : String(error.errors);
  }
  return "Upload failed";
};

async function uploadFile(
  organizationId: number,
  file: File
): Promise<SharedFile> {
  const formData = new FormData();
  formData.append("file", file);
  // For the server's upload policy (UploadPolicy kinds)
  formData.append("kind", "share");
  const response = await api.post<SharedFile & { success?: boolean }>(
    `/organizations/${organizationId}/files`,
    formData
  );
  return {
    blob_id: response.blob_id,
    sgid: response.sgid,
    filename: response.filename,
    url: response.url,
    content_type: response.content_type,
    byte_size: response.byte_size,
  };
}

let inFlight: Promise<SharedItems | null> | null = null;

/**
 * Upload what the Android app or the service worker kept, with the composer's limits and its
 * error for each file left out, and forget the stash. Null when there is none.
 * One upload at a time, however many times the screen mounts.
 */
export function uploadShareStash(
  organizationId: number,
  /** Called when there is a stash to upload */
  onUploading?: () => void
): Promise<SharedItems | null> {
  if (inFlight) {
    onUploading?.();
    return inFlight;
  }
  inFlight = (async () => {
    const stash = await readStash();
    if (!stash) return null;
    onUploading?.();
    const { meta } = stash;
    const items: SharedItems = {
      organization_id: organizationId,
      title: meta.title,
      text: meta.text,
      url: meta.url,
      files: [],
      errors: [],
    };

    if (meta.files.length > MAX_SHARED_FILES) {
      items.errors.push(
        `You can share up to ${MAX_SHARED_FILES} files at once. The first ${MAX_SHARED_FILES} were kept.`
      );
    }
    for (const [index, stashed] of meta.files.entries()) {
      if (index >= MAX_SHARED_FILES) break;
      if (stashed.size > MAX_ATTACHMENT_SIZE || !stashed.key) {
        items.errors.push(`${stashed.name}: ${ATTACHMENT_TOO_LARGE_ERROR}`);
        continue;
      }
      try {
        const blob = await stash.read(stashed.key);
        if (!blob) throw new Error("missing");
        const file = new File([blob], stashed.name, {
          type: stashed.type,
        });
        items.files.push(await uploadFile(organizationId, file));
      } catch (error) {
        items.errors.push(`${stashed.name}: ${errorText(error)}`);
      }
    }

    await stash.clear();
    return items;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}
