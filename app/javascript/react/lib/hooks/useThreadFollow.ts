import { useContext, useSyncExternalStore } from "react";
import { QueryClient, QueryClientContext } from "@tanstack/react-query";
import { Message } from "../../types";
import { messagesService } from "../services/messages";
import { reportChannelNotFound } from "../utils/channelAccess";

// What the user last chose for a thread, by root id, with the server's
// `following` it was chosen over: the hover bar's menu, the phone sheet and
// the thread panel's header show the same, and a later read of the root
// that says otherwise wins again.
const choices = new Map<
  number,
  { over: boolean | undefined; following: boolean }
>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const choose = (
  rootId: number,
  over: boolean | undefined,
  following: boolean,
) => {
  choices.set(rootId, { over, following });
  listeners.forEach((listener) => listener());
};

type FollowedRoot = Pick<Message, "id" | "channel_id" | "following">;

// Follows or unfollows the thread of +root+ and refetches the Threads page
// and its sidebar item. What every menu shows changes at once, and back on
// failure. Resolves to the server's answer, or null on failure. The Threads
// page's row menu calls it directly: the row it was chosen on goes away
// (PCORE-871).
export async function setThreadFollowing(
  root: FollowedRoot,
  wanted: boolean,
  queryClient?: QueryClient,
) {
  const fromServer = root.following;
  choose(root.id, fromServer, wanted);
  try {
    const response = wanted
      ? await messagesService.followThread(root.channel_id, root.id)
      : await messagesService.unfollowThread(root.channel_id, root.id);
    choose(root.id, fromServer, response.following);
    queryClient?.invalidateQueries({ queryKey: ["threads"] });
    queryClient?.invalidateQueries({ queryKey: ["threadsUnread"] });
    return response;
  } catch (error) {
    if (!reportChannelNotFound(error, root.channel_id)) {
      console.error("Failed to change thread following:", error);
    }
    choose(root.id, fromServer, !wanted);
    return null;
  }
}

// Following a thread without replying, as Slack's "Follow thread"
// (PCORE-858). A root without `following` (one that came over the cable) is
// followed by its author. Following unmutes it. A change refetches the Threads page and its
// sidebar item.
export function useThreadFollow(
  root: Message,
  currentUserId?: number,
  onMutedChange?: (muted: boolean) => void,
) {
  const queryClient = useContext(QueryClientContext);
  const choice = useSyncExternalStore(subscribe, () => choices.get(root.id));
  const fromServer = root.following;
  const following =
    choice && choice.over === fromServer
      ? choice.following
      : (fromServer ?? root.user_id === currentUserId);

  const toggleFollow = async () => {
    const response = await setThreadFollowing(root, !following, queryClient);
    if (response) onMutedChange?.(response.muted);
  };

  return { following, toggleFollow };
}
