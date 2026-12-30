import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import { Channel, LastMessage } from "../../types";

// A message here, someone else's or the user's own
const MESSAGE_EVENTS = new Set(["new_message", "mention", "own_message"]);
const CHANGE_EVENTS = new Set(["message_edit", "message_delete"]);

// The later of two, by id: a refetch can bring a newer one than an event
const later = (a?: LastMessage | null, b?: LastMessage | null) =>
  !a ? b ?? null : !b ? a : a.id >= b.id ? a : b;

/**
 * Each DM's last message for the phone's DMs tab (PCORE-880), kept in step
 * live: a message event in a DM carries its last_message, so the row's
 * preview and time change without refetching the list. When the message
 * shown is edited or deleted, the list refetches for the server's.
 */
export function useDmLastMessages(
  rows: Channel[],
  organizationId: number | undefined
): Record<number, LastMessage | null> {
  const queryClient = useQueryClient();
  const [live, setLive] = useState<Record<number, LastMessage>>({});
  const shown = useRef<Record<number, LastMessage | null>>({});

  const lastMessages: Record<number, LastMessage | null> = {};
  for (const row of rows) {
    lastMessages[row.id] = later(row.last_message, live[row.id]);
  }
  shown.current = lastMessages;

  useNotificationSubscription((data) => {
    const channelId = data.channel_id;
    if (channelId == null || !(channelId in shown.current)) return;
    if (MESSAGE_EVENTS.has(data.type) && data.last_message) {
      const message = data.last_message as LastMessage;
      setLive((current) => ({ ...current, [channelId]: message }));
    } else if (
      CHANGE_EVENTS.has(data.type) &&
      shown.current[channelId]?.id === data.message_id
    ) {
      setLive((current) => {
        const rest = { ...current };
        delete rest[channelId];
        return rest;
      });
      queryClient.invalidateQueries({ queryKey: ["directMessages", organizationId] });
    }
  });

  return lastMessages;
}
