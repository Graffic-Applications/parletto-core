import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChannelBookmark } from "../../types";
import { channelBookmarksService } from "../services/channelBookmarks";
import { isNotFoundError, reportChannelNotFound } from "../utils/channelAccess";
import { extractErrorMessage } from "../utils/errorHandling";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";

export const channelBookmarksQueryKey = (channelId: number) => [
  "channelBookmarks",
  channelId,
];

/**
 * A channel's bookmarks in bar order, shared by the bar under the header and
 * the channel details, with remove and move. Refetched whenever a member
 * changes one.
 */
export const useChannelBookmarks = (
  channelId: number,
  { enabled = true }: { enabled?: boolean } = {},
) => {
  const queryClient = useQueryClient();

  const { data: bookmarks = [] } = useQuery({
    queryKey: channelBookmarksQueryKey(channelId),
    queryFn: async () =>
      (await channelBookmarksService.list(channelId)).bookmarks,
    enabled: enabled && !!channelId,
    // A 404 means the channel is gone or the user isn't a member, which the
    // channel page shows itself
    retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 1,
  });

  const refresh = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: channelBookmarksQueryKey(channelId),
      }),
    [queryClient, channelId],
  );

  useNotificationSubscription((data) => {
    if (data.type === "bookmark_update" && data.channel_id === channelId)
      refresh();
  });

  const remove = async (bookmark: ChannelBookmark) => {
    try {
      await channelBookmarksService.remove(channelId, bookmark.id);
      toast.success("Bookmark removed");
    } catch (error) {
      if (!reportChannelNotFound(error, channelId)) {
        toast.error(extractErrorMessage(error, "Couldn't remove the bookmark"));
      }
    }
    await refresh();
  };

  // Moves a bookmark to index in bar order, 0 being first
  const move = async (bookmark: ChannelBookmark, index: number) => {
    try {
      await channelBookmarksService.move(channelId, bookmark.id, index);
    } catch (error) {
      if (!reportChannelNotFound(error, channelId)) {
        toast.error(extractErrorMessage(error, "Couldn't move the bookmark"));
      }
    }
    await refresh();
  };

  return { bookmarks, remove, move };
};
