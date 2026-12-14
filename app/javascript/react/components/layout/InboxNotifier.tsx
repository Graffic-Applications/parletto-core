import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  NotificationData,
  useNotificationSubscription,
} from "../../contexts/NotificationsContext";
import { InboxNotification } from "../../lib/services/inbox";

/**
 * A new invitation to join another organization ("notifications_changed"
 * with the notification): a toast that stays until dismissed, with a link to
 * the inbox, whichever organization is open. The push covers a hidden tab.
 * Renders nothing.
 */
export const InboxNotifier: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  useNotificationSubscription((data: NotificationData) => {
    if (data.type !== "notifications_changed" || !data.notification) return;
    // The inbox is open: it refetches and shows the invitation itself
    if (location.pathname === "/notifications") return;

    const notification = data.notification as InboxNotification;
    const { organization, invited_by_name } = notification.invitation;
    const text = invited_by_name
      ? `${invited_by_name} invited you to join ${organization.name}`
      : `You were invited to join ${organization.name}`;

    toast(text, {
      id: `invitation-${notification.invitation.id}`,
      duration: Infinity,
      closeButton: true,
      action: { label: "View", onClick: () => navigate("/notifications") },
    });
  });

  return null;
};
