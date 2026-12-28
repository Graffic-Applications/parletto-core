import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { channelsService } from "../services/channels";
import { useOrganization } from "../../contexts/OrganizationContext";
import { extractErrorMessage } from "../utils/errorHandling";
import type { Channel, NotificationLevel } from "../../types";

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

/**
 * Sets the user's notification level for a channel or DM (Mute is the
 * "muted" level): the channel and the sidebar refetch. Shared by the
 * channel page and the sidebar's long-press sheet.
 */
export const useSetNotificationLevel = (
  channelId: number,
  onError: ErrorHandler = toastError
) => {
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();

  return useMutation({
    mutationFn: (level: NotificationLevel) =>
      channelsService.setNotificationLevel(channelId, level),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      toast.success(NOTIFICATION_LEVEL_TOASTS[data.notification_level]);
    },
    onError: onError("Failed to change notifications"),
  });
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
