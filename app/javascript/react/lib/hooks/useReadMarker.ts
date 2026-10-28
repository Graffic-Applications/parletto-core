import { useEffect, useMemo, useState } from "react";
import { ChannelWithMembership } from "../../types";

interface ReadMarker {
  channelId: number;
  lastReadAt: string | null;
}

/**
 * The channel's read state from before it was opened, for the "New messages"
 * divider. It is taken from a channel response fetched during this visit
 * (not one cached from an earlier visit, which predates that visit's
 * mark-as-read), and only then is the channel marked read, so the reset
 * can't overtake it. It stays the same until another channel is opened.
 */
export const useReadMarker = (
  channelId: number,
  channel: ChannelWithMembership | undefined,
  dataUpdatedAt: number,
  markAsRead: (channelId: number) => void
): { lastReadAt: string | null; ready: boolean } => {
  const [marker, setMarker] = useState<ReadMarker | null>(null);
  const openedAt = useMemo(() => Date.now(), [channelId]);

  useEffect(() => {
    if (!channelId || channel?.id !== channelId) return;
    if (dataUpdatedAt < openedAt || marker?.channelId === channelId) return;
    setMarker({
      channelId,
      lastReadAt: channel.membership?.last_read_at ?? null,
    });
    markAsRead(channelId);
  }, [channelId, channel, dataUpdatedAt, openedAt, marker, markAsRead]);

  const ready = marker?.channelId === channelId;
  return { lastReadAt: ready ? marker.lastReadAt : null, ready };
};
