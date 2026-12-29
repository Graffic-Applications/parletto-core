import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  pendingConversation,
  settlePendingFromBroadcast,
  wakePendingMessages,
} from "../../lib/pendingMessages";

/**
 * Ties the messages on their way (PCORE-874) to the cable: your own
 * message's broadcast, often in before its POST answers, takes its
 * "Sending…" row's place, and a reconnect retries what is waiting for the
 * connection. Renders nothing.
 */
export const PendingMessagesBridge: React.FC = () => {
  const { user } = useAuth();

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
