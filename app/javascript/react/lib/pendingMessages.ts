import { useSyncExternalStore } from "react";
import { ApiError } from "./api";
import { messagesService } from "./services/messages";
import { handleApiError } from "./utils/errorHandling";
import {
  dismissUnresolvedMentions,
  showUnresolvedMentions,
} from "./unresolvedMentions";
import type { Message } from "../types";

/**
 * Messages sent from this page that the server hasn't confirmed yet
 * (PCORE-874). A send shows at once at the end of its conversation as
 * "Sending…"; on a dead or flaky connection it is retried, and after
 * SEND_BUDGET_MS, or when the server refuses it, it reads "Not sent · Tap to
 * retry". Every attempt carries the same Idempotency-Key, so a retry of a
 * request that did reach the server gets the first one's message back
 * instead of posting it twice.
 *
 * They are kept on this device too, per user and organization, in
 * localStorage under `pending:<user>:<org>` (PCORE-882), so a reload, the
 * phone killing the page or the app being relaunched doesn't lose them: once
 * bindPendingMessages names the user and organization, what was still on its
 * way comes back as "Not sent · Tap to retry". Not sent again by itself, as
 * the user may not want it any more; a retry repeats the same key. Older than
 * PENDING_MAX_AGE_MS they are dropped, and signing out clears them
 * (clearUserPendingMessages, next to clearUserDrafts).
 */

export type PendingStatus = "sending" | "failed";

export interface PendingMessage {
  // The Idempotency-Key, also the row's key
  key: string;
  // "channel:<id>" or "thread:<root id>", from pendingConversation
  conversation: string;
  content: string;
  status: PendingStatus;
  createdAt: string;
}

// Where the message goes, kept so a send can be repeated after a reload
export interface PendingTarget {
  channelId: number;
  // A thread reply's root message
  rootId?: number;
  alsoInChannel?: boolean;
}

type Send = (idempotencyKey: string, signal: AbortSignal) => Promise<Message>;

export interface QueueOptions {
  conversation: string;
  content: string;
  target: PendingTarget;
  // One attempt: the same key every time, aborted after ATTEMPT_TIMEOUT_MS.
  // By default the POST target names
  send?: Send;
  // A refusal (a 4xx): true when it has been dealt with, to skip the toast
  onRejected?: (error: unknown) => boolean | void;
}

export const pendingConversation = (
  kind: "channel" | "thread",
  id: number
) => `${kind}:${id}`;

// Before the row reads "Not sent"
export const SEND_BUDGET_MS = 60_000;
// The waits between attempts; after the last one the next attempt waits for
// the connection to come back (online, foreground, cable reconnect)
export const RETRY_DELAYS_MS = [2_000, 5_000, 15_000];
export const ATTEMPT_TIMEOUT_MS = 15_000;

// System tests shorten the budget, as waiting a minute for "Not sent" would
// make them slow
const sendBudgetMs = () =>
  (typeof window !== "undefined" &&
    (window as { __pendingSendBudgetMs?: number }).__pendingSendBudgetMs) ||
  SEND_BUDGET_MS;

// Unsent messages older than this are not brought back
export const PENDING_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface Entry extends PendingMessage {
  target: PendingTarget;
  send: Send;
  // The localStorage key it is kept under, once the user and organization
  // are known
  storageKey: string | null;
  onRejected?: QueueOptions["onRejected"];
  // When this round of attempts started: queued, or Retry tapped
  startedAt: number;
  // Failed for want of a connection: a reconnect retries it by itself
  networkFailure: boolean;
}

type Listener = () => void;
type SentListener = (message: Message) => void;

let entries: Entry[] = [];
// The public snapshot per conversation, stable between changes
const snapshots = new Map<string, PendingMessage[]>();
const listeners = new Set<Listener>();
const sentListeners = new Map<string, Set<SentListener>>();
// Conversations with a send loop running: one request at a time each, so
// messages arrive in the order they were sent
const pumping = new Set<string>();
// Resolves the waits between attempts early
let wakeWaiters: Array<() => void> = [];
let wakeListening = false;

const EMPTY: PendingMessage[] = [];

// The user and organization new messages are kept for
let boundStorageKey: string | null = null;
// Storage keys this page has written, to empty them when their last entry
// goes
const writtenKeys = new Set<string>();
// Entries this page has had: another tab's are left alone when writing
const seenKeys = new Set<string>();

const STORAGE_KEY = /^pending:(\d+):(\d+)$/;

export const pendingStorageKey = (userId: number, organizationId: number) =>
  `pending:${userId}:${organizationId}`;

// What is kept of an entry
interface StoredEntry {
  key: string;
  conversation: string;
  content: string;
  // The plain text, as it read
  text: string;
  target: PendingTarget;
  createdAt: string;
}

const readStored = (storageKey: string): StoredEntry[] => {
  try {
    const value = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(value)
      ? value.filter(
          (entry: StoredEntry) =>
            entry &&
            typeof entry.key === "string" &&
            typeof entry.conversation === "string" &&
            typeof entry.content === "string" &&
            typeof entry.createdAt === "string" &&
            typeof entry.target?.channelId === "number"
        )
      : [];
  } catch {
    return [];
  }
};

const plainText = (html: string) => {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
};

const stored = ({
  key,
  conversation,
  content,
  target,
  createdAt,
}: Entry): StoredEntry => ({
  key,
  conversation,
  content,
  text: plainText(content),
  target,
  createdAt,
});

// Storage full or disabled: they are only kept in memory, as before
const persist = () => {
  if (typeof window === "undefined") return;
  const storageKeys = new Set(writtenKeys);
  entries.forEach((entry) => {
    if (entry.storageKey) storageKeys.add(entry.storageKey);
  });
  storageKeys.forEach((storageKey) => {
    const own = entries.filter((entry) => entry.storageKey === storageKey);
    const others = readStored(storageKey).filter(
      (entry) => !seenKeys.has(entry.key)
    );
    const kept = [...others, ...own.map(stored)];
    try {
      if (kept.length === 0) {
        window.localStorage.removeItem(storageKey);
        writtenKeys.delete(storageKey);
      } else {
        window.localStorage.setItem(storageKey, JSON.stringify(kept));
        writtenKeys.add(storageKey);
      }
    } catch {
      // Ignore storage errors
    }
  });
};

const emit = () => {
  snapshots.clear();
  persist();
  listeners.forEach((listener) => listener());
};

const publicView = ({ key, conversation, content, status, createdAt }: Entry) => ({
  key,
  conversation,
  content,
  status,
  createdAt,
});

const update = (key: string, changes: Partial<Entry>) => {
  entries = entries.map((entry) =>
    entry.key === key ? { ...entry, ...changes } : entry
  );
  emit();
};

const remove = (key: string) => {
  entries = entries.filter((entry) => entry.key !== key);
  emit();
};

const find = (key: string) => entries.find((entry) => entry.key === key);

const newKey = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const offline = () =>
  typeof navigator !== "undefined" && navigator.onLine === false;

// A network error, a timeout, a server that is down or busy: worth trying
// again. Other 4xx are refusals (no access any more, too long, ...).
export const isRetryableSendError = (error: unknown) => {
  if (!(error instanceof ApiError)) return true;
  const { status } = error;
  return (
    status === 0 ||
    status === 408 ||
    status === 409 ||
    status === 429 ||
    status >= 500
  );
};

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      wakeWaiters = wakeWaiters.filter((waiter) => waiter !== finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    wakeWaiters.push(finish);
  });

const attempt = async (entry: Entry) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  try {
    return await entry.send(entry.key, controller.signal);
  } finally {
    clearTimeout(timer);
  }
};

// A broadcast may have settled it already; the list merges the message by
// id either way
const delivered = (entry: Entry, message: Message) => {
  if (find(entry.key)) remove(entry.key);
  sentListeners.get(entry.conversation)?.forEach((listener) => listener(message));
};

const refused = (entry: Entry, error: unknown) => {
  update(entry.key, { status: "failed", networkFailure: false });
  if (entry.onRejected?.(error) !== true) {
    handleApiError(error, "Message not sent.");
  }
};

// Sends the conversation's messages one by one, oldest first
const pump = async (conversation: string) => {
  if (pumping.has(conversation)) return;
  pumping.add(conversation);
  try {
    for (;;) {
      const entry = entries.find(
        (e) => e.conversation === conversation && e.status === "sending"
      );
      if (!entry) return;
      await sendWithRetries(entry);
    }
  } finally {
    pumping.delete(conversation);
  }
};

const sendWithRetries = async (entry: Entry) => {
  const deadline = entry.startedAt + sendBudgetMs();
  for (let tries = 0; ; tries++) {
    if (!offline()) {
      try {
        delivered(entry, await attempt(entry));
        return;
      } catch (error) {
        if (!find(entry.key)) return;
        if (!isRetryableSendError(error)) {
          refused(entry, error);
          return;
        }
      }
    }
    // Settled by its broadcast while the request was failing
    if (!find(entry.key)) return;
    const left = deadline - Date.now();
    if (left <= 0) {
      update(entry.key, { status: "failed", networkFailure: true });
      return;
    }
    const delay = offline()
      ? left
      : Math.min(RETRY_DELAYS_MS[tries] ?? left, left);
    await wait(delay);
    if (!find(entry.key)) return;
  }
};

// One attempt at the POST the target names. Its answer also names who the
// mentions left out, for the sender's notice (PCORE-917)
const sendTo =
  ({ channelId, rootId, alsoInChannel }: PendingTarget, content: string): Send =>
  async (idempotencyKey, signal) => {
    const response =
      rootId === undefined
        ? await messagesService.create(
            channelId,
            { content },
            { idempotencyKey, signal }
          )
        : await messagesService.replies(
            channelId,
            rootId,
            { content, ...(alsoInChannel && { also_in_channel: true }) },
            { idempotencyKey, signal }
          );
    showUnresolvedMentions(response.message?.id, response.unresolved_mentions);
    return response.message;
  };

/** Shows the message at once and sends it, retrying on a bad connection */
export const queuePendingMessage = ({
  conversation,
  content,
  target,
  send,
  onRejected,
}: QueueOptions): string => {
  // The next send takes the not-in-channel notice away
  dismissUnresolvedMentions();
  const key = newKey();
  seenKeys.add(key);
  entries = [
    ...entries,
    {
      key,
      conversation,
      content,
      status: "sending",
      createdAt: new Date().toISOString(),
      target,
      send: send ?? sendTo(target, content),
      storageKey: boundStorageKey,
      onRejected,
      startedAt: Date.now(),
      networkFailure: false,
    },
  ];
  emit();
  listenForWake();
  void pump(conversation);
  return key;
};

/** "Tap to retry": another round of attempts with the same key */
export const retryPendingMessage = (key: string) => {
  const entry = find(key);
  if (!entry || entry.status !== "failed") return;
  update(key, { status: "sending", startedAt: Date.now(), networkFailure: false });
  void pump(entry.conversation);
};

/** Delete on a message that wasn't sent */
export const discardPendingMessage = (key: string) => {
  const entry = find(key);
  if (!entry || entry.status !== "failed") return;
  remove(key);
};

/**
 * The connection may be back (online, foreground, cable reconnect): waits
 * between attempts end now, and messages that failed for want of a
 * connection are tried again.
 */
export const wakePendingMessages = () => {
  const now = Date.now();
  const restart = entries.filter(
    (entry) => entry.status === "failed" && entry.networkFailure
  );
  if (restart.length > 0) {
    const keys = new Set(restart.map((entry) => entry.key));
    entries = entries.map((entry) =>
      keys.has(entry.key)
        ? { ...entry, status: "sending", startedAt: now, networkFailure: false }
        : entry
    );
    emit();
  }
  const waiters = wakeWaiters;
  wakeWaiters = [];
  waiters.forEach((waiter) => waiter());
  new Set(entries.map((entry) => entry.conversation)).forEach(
    (conversation) => void pump(conversation)
  );
};

// Coming back online or to the foreground may mean the connection is back
const listenForWake = () => {
  if (wakeListening || typeof window === "undefined") return;
  wakeListening = true;
  window.addEventListener("online", wakePendingMessages);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") wakePendingMessages();
  });
};

/**
 * Your own message arrived over the cable, possibly before its POST
 * answered: the oldest pending message in that conversation with the same
 * text is settled by it, so the list doesn't show it twice.
 */
export const settlePendingFromBroadcast = (
  conversation: string,
  message: Pick<Message, "content">
) => {
  const candidates = entries.filter(
    (entry) => entry.conversation === conversation && entry.status === "sending"
  );
  if (candidates.length === 0) return false;
  const text = plainText(message.content ?? "");
  const match = candidates.find((entry) => plainText(entry.content) === text);
  if (!match) return false;
  remove(match.key);
  return true;
};

/** A message sent from here, from its POST's reply, for the list to merge */
export const onPendingMessageSent = (
  conversation: string,
  listener: SentListener
) => {
  let set = sentListeners.get(conversation);
  if (!set) {
    set = new Set();
    sentListeners.set(conversation, set);
  }
  set.add(listener);
  return () => {
    set!.delete(listener);
    if (set!.size === 0) sentListeners.delete(conversation);
  };
};

/**
 * The signed-in user and organization (null when there is none): messages
 * sent from now on are kept for them, and theirs from before a reload come
 * back as Not sent. Ones older than PENDING_MAX_AGE_MS are dropped.
 */
export const bindPendingMessages = (
  userId: number | null,
  organizationId: number | null
) => {
  const storageKey =
    userId !== null && organizationId !== null
      ? pendingStorageKey(userId, organizationId)
      : null;
  if (storageKey === boundStorageKey) return;
  boundStorageKey = storageKey;
  if (!storageKey) return;
  const oldest = Date.now() - PENDING_MAX_AGE_MS;
  const fresh = readStored(storageKey).filter((entry) => {
    if (seenKeys.has(entry.key)) return false;
    // Seen, so the next write leaves out the expired ones
    seenKeys.add(entry.key);
    return Date.parse(entry.createdAt) >= oldest;
  });
  const restored: Entry[] = fresh
    .map((entry) => ({
      key: entry.key,
      conversation: entry.conversation,
      content: entry.content,
      // It may have reached the server before the page died: only the user
      // sends it again, with the same key
      status: "failed",
      createdAt: entry.createdAt,
      target: entry.target,
      send: sendTo(entry.target, entry.content),
      storageKey,
      startedAt: 0,
      networkFailure: false,
    }));
  // Sent before the organization was known
  entries = [
    ...restored,
    ...entries.map((entry) =>
      entry.storageKey ? entry : { ...entry, storageKey }
    ),
  ];
  // Writes the expired ones away too
  writtenKeys.add(storageKey);
  emit();
  listenForWake();
};

/** Sign-out: forget the user's unsent messages on this device */
export const clearUserPendingMessages = (userId: number) => {
  const mine = (storageKey: string | null) =>
    storageKey !== null && STORAGE_KEY.exec(storageKey)?.[1] === String(userId);
  try {
    const storage = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && mine(key)) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
  } catch {
    // Ignore storage errors
  }
  [...writtenKeys].forEach((key) => {
    if (mine(key)) writtenKeys.delete(key);
  });
  if (mine(boundStorageKey)) boundStorageKey = null;
  const kept = entries.filter((entry) => !mine(entry.storageKey));
  if (kept.length !== entries.length) {
    entries = kept;
    emit();
  }
};

const subscribe = (listener: Listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const snapshot = (conversation: string | null) => {
  if (!conversation) return EMPTY;
  let list = snapshots.get(conversation);
  if (!list) {
    const own = entries.filter((entry) => entry.conversation === conversation);
    list = own.length === 0 ? EMPTY : own.map(publicView);
    snapshots.set(conversation, list);
  }
  return list;
};

/** The conversation's pending messages, oldest first */
export const usePendingMessages = (conversation: string | null) =>
  useSyncExternalStore(subscribe, () => snapshot(conversation));

let failedChannelIds: number[] = [];
let failedChannelIdsKey = "";

const failedChannelsSnapshot = () => {
  const ids = [
    ...new Set(
      entries
        .filter(
          (entry) =>
            entry.status === "failed" && entry.target.rootId === undefined
        )
        .map((entry) => entry.target.channelId)
    ),
  ].sort((a, b) => a - b);
  const key = ids.join(",");
  if (key !== failedChannelIdsKey) {
    failedChannelIdsKey = key;
    failedChannelIds = ids;
  }
  return failedChannelIds;
};

/** Channels and DMs with a "Not sent" message, for the sidebar's pencil */
export const useFailedPendingChannelIds = () =>
  useSyncExternalStore(subscribe, failedChannelsSnapshot);

/** Tests: forget everything */
export const resetPendingMessages = () => {
  entries = [];
  boundStorageKey = null;
  writtenKeys.clear();
  seenKeys.clear();
  pumping.clear();
  const waiters = wakeWaiters;
  wakeWaiters = [];
  waiters.forEach((waiter) => waiter());
  sentListeners.clear();
  emit();
};
