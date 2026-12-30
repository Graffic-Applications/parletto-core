import { useEffect } from "react";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import {
  bindPendingMessages,
  pendingConversation,
  settlePendingFromBroadcast,
  wakePendingMessages,
} from "../../lib/pendingMessages";

/**
 * Ties the messages on their way (PCORE-874) to the cable: your own
 * message's broadcast, often in before its POST answers, takes its
 * "Sending…" row's place, and a reconnect retries what is waiting for the
 * connection. It also tells the store whose they are, so they are kept on
 * this device and the ones a reload interrupted come back (PCORE-882).
 * Renders nothing.
 */
export const PendingMessagesBridge: React.FC = () => {
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const userId = user?.id ?? null;
  const organizationId = currentOrganization?.id ?? null;

  useEffect(() => {
    bindPendingMessages(userId, organizationId);
  }, [userId, organizationId]);

  useNotificationSubscription((data) => {
    if (data.type === "connected" || data.type === "reconnected") {
      wakePendingMessages();
      return;
    }
    const message = data.message;
    if (data.type !== "new_message" || !message || !user) return;
    if (message.user_id !== user.id) return;
    settlePendingFromBroadcast(
      message.thread_root_id
        ? pendingConversation("thread", message.thread_root_id)
        : pendingConversation("channel", message.channel_id),
      message
    );
  });

  return null;
};
