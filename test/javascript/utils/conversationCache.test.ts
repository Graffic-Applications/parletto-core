import {
  CONVERSATION_ENTRIES,
  CONVERSATION_MESSAGES,
  CONVERSATIONS_MAX_SIZE,
  cacheConversationChannel,
  cacheConversationMessages,
  cacheSidebar,
  cacheThread,
  clearAllOrganizationCaches,
  clearOrganizationCache,
  readCachedConversation,
  readCachedThread,
} from "../../../app/javascript/react/lib/utils/organizationCache";
import { setSigningOut } from "../../../app/javascript/react/lib/utils/signedOut";
import { OFFLINE_CACHE } from "../../../app/javascript/react/lib/utils/offlineShell";
import type {
  ChannelWithMembership,
  Message,
} from "../../../app/javascript/react/types";

const message = (id: number, body = `m${id}`) =>
  ({ id, body, channel_id: 1, user_id: 2 }) as unknown as Message;
const messages = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => message(from + i));
const channel = (id: number) =>
  ({ id, name: `c${id}`, membership: { last_read_at: null } }) as unknown as ChannelWithMembership;

describe("conversation cache (PCORE-879)", () => {
  const deleteCache = jest.fn(() => Promise.resolve(true));

  beforeEach(() => {
    window.localStorage.clear();
    deleteCache.mockClear();
    Object.defineProperty(window, "caches", {
      configurable: true,
      value: { delete: deleteCache },
    });
  });

  afterEach(() => {
    setSigningOut(false);
    delete (window as { caches?: unknown }).caches;
  });

  it("reads back a channel's messages and details", () => {
    cacheConversationMessages(5, 1, messages(1, 3), false, "2026-12-29T10:00:00Z");
    cacheConversationChannel(5, channel(1));

    expect(readCachedConversation(5, 1)).toEqual({
      channel: channel(1),
      messages: messages(1, 3),
      hasMore: false,
      syncedAt: "2026-12-29T10:00:00Z",
    });
    expect(readCachedConversation(5, 2)).toBeUndefined();
    // Only the user's own
    expect(readCachedConversation(6, 1)).toBeUndefined();
  });

  it("keeps the newest messages only, and says there are more", () => {
    cacheConversationMessages(5, 1, messages(1, CONVERSATION_MESSAGES + 10), false, undefined);

    const cached = readCachedConversation(5, 1)!;
    expect(cached.messages).toHaveLength(CONVERSATION_MESSAGES);
    expect(cached.messages[0].id).toBe(11);
    expect(cached.messages.at(-1)!.id).toBe(CONVERSATION_MESSAGES + 10);
    expect(cached.hasMore).toBe(true);
  });

  it("keeps a thread's root and newest replies", () => {
    cacheThread(5, 1, {
      rootMessage: message(100),
      replies: messages(101, 101 + CONVERSATION_MESSAGES),
      hasMore: false,
      olderReplyCount: 0,
      syncedAt: "s",
    });

    const thread = readCachedThread(5, 1, 100)!;
    expect(thread.rootMessage.id).toBe(100);
    expect(thread.replies).toHaveLength(CONVERSATION_MESSAGES);
    expect(thread.replies[0].id).toBe(102);
    expect(thread.hasMore).toBe(true);
    expect(thread.olderReplyCount).toBe(1);
    expect(readCachedThread(5, 1, 101)).toBeUndefined();
  });

  it("drops the conversations opened longest ago first", () => {
    for (let id = 1; id <= CONVERSATION_ENTRIES; id++) {
      cacheConversationMessages(5, id, messages(id, id), false, undefined);
    }
    // Opened again: newest again
    cacheConversationChannel(5, channel(1));
    cacheConversationMessages(5, 99, messages(99, 99), false, undefined);

    expect(readCachedConversation(5, 1)?.channel).toEqual(channel(1));
    expect(readCachedConversation(5, 2)).toBeUndefined();
    expect(readCachedConversation(5, 3)).toBeDefined();
    expect(readCachedConversation(5, 99)).toBeDefined();
  });

  it("stays under the size cap, newest kept", () => {
    const big = "x".repeat(Math.ceil(CONVERSATIONS_MAX_SIZE / 3));
    cacheConversationMessages(5, 1, [message(1, big)], false, undefined);
    cacheConversationMessages(5, 2, [message(2, big)], false, undefined);
    cacheConversationMessages(5, 3, [message(3, big)], false, undefined);

    expect(window.localStorage.getItem("conversations:5")!.length).toBeLessThanOrEqual(
      CONVERSATIONS_MAX_SIZE
    );
    expect(readCachedConversation(5, 1)).toBeUndefined();
    expect(readCachedConversation(5, 2)).toBeDefined();
    expect(readCachedConversation(5, 3)).toBeDefined();
  });

  it("is dropped when someone else signs in on this browser", () => {
    cacheConversationMessages(5, 1, messages(1, 2), false, undefined);
    cacheSidebar(6, 1, "channels", []);

    expect(readCachedConversation(5, 1)).toBeUndefined();
  });

  it("is cleared on sign-out, with the page kept for opening offline", () => {
    cacheConversationMessages(5, 1, messages(1, 2), false, undefined);
    clearOrganizationCache(5);
    expect(readCachedConversation(5, 1)).toBeUndefined();
    expect(deleteCache).toHaveBeenCalledWith(OFFLINE_CACHE);

    cacheConversationMessages(7, 1, messages(1, 2), false, undefined);
    clearAllOrganizationCaches();
    expect(window.localStorage.getItem("conversations:7")).toBeNull();
  });

  it("drops the page kept for opening offline when signing out", () => {
    setSigningOut(true);

    expect(deleteCache).toHaveBeenCalledWith(OFFLINE_CACHE);
  });
});
