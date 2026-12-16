import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Message, Pin } from "../types";
import { pinsService } from "../lib/services/pins";
import {
  isNotFoundError,
  reportChannelNotFound,
} from "../lib/utils/channelAccess";
import { extractErrorMessage } from "../lib/utils/errorHandling";
import { useNotificationSubscription } from "./NotificationsContext";

/**
 * The open channel's pinned messages, shared by the header's
 * Pinned list and the Pin/Unpin action in each message's menu. Refetched
 * whenever a member pins or unpins, so the count stays live.
 */
interface ChannelPinsContextType {
  pins: Pin[];
  isLoading: boolean;
  isPinned: (messageId: number) => boolean;
  // The message's pin, for its "Pinned by" marker
  pinFor: (messageId: number) => Pin | undefined;
  // "Pin to channel", or "Pin to conversation" in a DM, as in Slack. The
  // page sets it once the channel has loaded.
  place: PinPlace;
  setPlace: (place: PinPlace) => void;
  togglePin: (message: Pick<Message, "id" | "channel_id">) => Promise<void>;
}

export type PinPlace = "channel" | "conversation";

// The menu item that pins or unpins a message
export const pinActionLabel = (isPinned: boolean, place: PinPlace) =>
  isPinned ? `Unpin from ${place}` : `Pin to ${place}`;

const ChannelPinsContext = createContext<ChannelPinsContextType | undefined>(
  undefined
);

export const channelPinsQueryKey = (channelId: number) => [
  "channelPins",
  channelId,
];

export const ChannelPinsProvider: React.FC<{
  channelId: number;
  children: React.ReactNode;
}> = ({ channelId, children }) => {
  const queryClient = useQueryClient();
  const queryKey = channelPinsQueryKey(channelId);
  const [place, setPlace] = useState<PinPlace>("channel");

  const { data: pins = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => (await pinsService.list(channelId)).pins,
    enabled: !!channelId,
    // A 404 means the channel is gone or the user isn't a member, which the
    // channel page shows itself
    retry: (failureCount, error) =>
      !isNotFoundError(error) && failureCount < 1,
  });

  const refresh = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: channelPinsQueryKey(channelId),
      }),
    [queryClient, channelId]
  );

  useNotificationSubscription((data) => {
    if (data.type === "pin_update" && data.channel_id === channelId) refresh();
  });

  const pinsById = useMemo(
    () => new Map(pins.map((pin) => [pin.message_id, pin])),
    [pins]
  );
  const isPinned = useCallback(
    (messageId: number) => pinsById.has(messageId),
    [pinsById]
  );
  const pinFor = useCallback(
    (messageId: number) => pinsById.get(messageId),
    [pinsById]
  );

  const togglePin = useCallback(
    async (message: Pick<Message, "id" | "channel_id">) => {
      const wasPinned = pinsById.has(message.id);
      try {
        if (wasPinned) {
          await pinsService.unpin(message.channel_id, message.id);
          toast.success("Message unpinned");
        } else {
          await pinsService.pin(message.channel_id, message.id);
          toast.success("Message pinned");
        }
      } catch (error) {
        if (!reportChannelNotFound(error, message.channel_id)) {
          toast.error(
            extractErrorMessage(
              error,
              wasPinned ? "Couldn't unpin the message" : "Couldn't pin the message"
            )
          );
        }
      }
      await refresh();
    },
    [pinsById, refresh]
  );

  const value = useMemo(
    () => ({ pins, isLoading, isPinned, pinFor, place, setPlace, togglePin }),
    [pins, isLoading, isPinned, pinFor, place, togglePin]
  );

  return (
    <ChannelPinsContext.Provider value={value}>
      {children}
    </ChannelPinsContext.Provider>
  );
};

// Undefined outside a channel page, where messages can't be pinned
export const useChannelPins = () => useContext(ChannelPinsContext);
