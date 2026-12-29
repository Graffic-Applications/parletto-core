import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { channelsService } from "../services/channels";
import { useOrganization } from "../../contexts/OrganizationContext";
import { extractErrorMessage } from "../utils/errorHandling";
import type {
  Channel,
  ChannelWithMembership,
  NotificationLevel,
} from "../../types";

// Confirms the notification level picked in the channel details or the
// sidebar's long-press sheet
export const NOTIFICATION_LEVEL_TOASTS: Record<NotificationLevel, string> = {
  all: "Notifying you of all messages",
  mentions: "Notifying you of mentions only",
  nothing: "Not notifying you of this channel",
  muted: "Channel muted",
};

type ErrorHandler = (fallback: string) => (error: unknown) => void;

const toastError: ErrorHandler = (fallback) => (error) => {
  toast.error(extractErrorMessage(error, fallback));
};

type ChannelShow = { channel: ChannelWithMembership };

/**
 * Sets the user's notification level for any channel or DM (Mute is the
 * "muted" level): mutate({ channelId, level }). The sidebar dims a muted
 * row and moves it at once (PCORE-841), the channel's own JSON follows, and
 * both are put back if the server refuses, then refetch. The sidebar's row
 * menu uses this one.
 */
export const useSetChannelNotificationLevel = (
  onError: ErrorHandler = toastError
) => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const listKeys = [
    ["channels", currentOrganization?.id],
    ["directMessages", currentOrganization?.id],
  ];

  // Writes a level into the lists and the channel's JSON; muted follows it
  const write = (channelId: number, level: NotificationLevel) => {
    const muted = level === "muted";
    for (const queryKey of listKeys) {
      queryClient.setQueryData<Channel[]>(queryKey, (list) =>
        list?.map((channel) =>
          channel.id === channelId ? { ...channel, muted } : channel
        )
      );
    }
    queryClient.setQueryData<ChannelShow>(["channel", channelId], (current) =>
      current && {
        ...current,
        channel: {
          ...current.channel,
          muted,
          membership: current.channel.membership && {
            ...current.channel.membership,
            muted,
            notification_level: level,
          },
        },
      }
    );
  };

  // The level it had: the channel's JSON knows it, the lists only muted
  const levelOf = (channelId: number): NotificationLevel | undefined => {
    const membership = queryClient.getQueryData<ChannelShow>([
      "channel",
      channelId,
    ])?.channel.membership;
    if (membership) {
      return membership.notification_level ?? (membership.muted ? "muted" : "all");
    }
    for (const queryKey of listKeys) {
      const channel = queryClient
        .getQueryData<Channel[]>(queryKey)
        ?.find((c) => c.id === channelId);
      if (channel?.muted !== undefined) return channel.muted ? "muted" : "all";
    }
    return undefined;
  };

  return useMutation({
    mutationFn: ({
      channelId,
      level,
    }: {
      channelId: number;
      level: NotificationLevel;
    }) => channelsService.setNotificationLevel(channelId, level),
    onMutate: ({ channelId, level }) => {
      // A refetch on its way would land after this and undo it
      for (const queryKey of [...listKeys, ["channel", channelId]]) {
        void queryClient.cancelQueries({ queryKey });
      }
      const previous = levelOf(channelId);
      write(channelId, level);
      return { previous };
    },
    onSuccess: (data) => {
      toast.success(NOTIFICATION_LEVEL_TOASTS[data.notification_level]);
    },
    onError: (error, { channelId }, context) => {
      if (context?.previous) write(channelId, context.previous);
      onError("Failed to change notifications")(error);
    },
    onSettled: (_data, _error, { channelId }) => {
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      for (const queryKey of listKeys) {
        queryClient.invalidateQueries({ queryKey });
      }
    },
  });
};

/**
 * The same for one channel: mutate(level). Shared by the channel page and
 * the sidebar's long-press sheet.
 */
export const useSetNotificationLevel = (
  channelId: number,
  onError: ErrorHandler = toastError
) => {
  const mutation = useSetChannelNotificationLevel(onError);
  return {
    mutate: (level: NotificationLevel) =>
      mutation.mutate({ channelId, level }),
  };
};

/**
 * Leaves a channel: the sidebar refetches without it, then +onLeft+ runs
 * (the channel page goes home).
 */
export const useLeaveChannel = (
  channelId: number,
  {
    onLeft,
    onError = toastError,
  }: { onLeft?: () => void; onError?: ErrorHandler } = {}
) => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();

  return useMutation({
    mutationFn: () => channelsService.leave(channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["directMessages", currentOrganization?.id],
      });
      toast.success("You have left the channel");
      onLeft?.();
    },
    onError: onError("Failed to leave channel"),
  });
};

/**
 * "Close conversation" on a DM or group DM (PCORE-827): mutate(channelId)
 * takes it off the sidebar at once, then +onClosed+ runs (an open copy
 * goes home). It comes back when a message arrives in it or the user opens
 * it again.
 */
export const useCloseConversation = ({
  onClosed,
  onError = toastError,
}: { onClosed?: (channelId: number) => void; onError?: ErrorHandler } = {}) => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const queryKey = ["directMessages", currentOrganization?.id];

  return useMutation({
    mutationFn: (channelId: number) => channelsService.close(channelId),
    onMutate: (channelId) => {
      // A refetch on its way would bring it back
      void queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<Channel[]>(queryKey, (list) =>
        list?.filter((channel) => channel.id !== channelId)
      );
      onClosed?.(channelId);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey });
    },
    onError: onError("Couldn't close the conversation. Try again."),
  });
};
