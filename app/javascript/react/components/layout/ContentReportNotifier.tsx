import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  NotificationData,
  useNotificationSubscription,
} from "../../contexts/NotificationsContext";
import { BrowserNotifications } from "../../lib/utils/browserNotifications";

/**
 * A new report, sent only to the organization's owners ("content_report"):
 * a toast that stays until dismissed, with a link to Settings → Reports, and
 * a browser notification when the tab is hidden. Renders nothing.
 */
export const ContentReportNotifier: React.FC<{
  organizationId: number | string;
}> = ({ organizationId }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useNotificationSubscription((data: NotificationData) => {
    if (data.type !== "content_report") return;
    if (String(data.organization_id) !== String(organizationId)) return;

    const path = `/organizations/${organizationId}/settings/reports`;
    const reported = String(data.reported_user_name);
    const text = `${data.reporter_name} reported ${
      data.about_message ? `a message from ${reported}` : reported
    }`;

    toast(text, {
      id: `content-report-${data.report_id}`,
      duration: Infinity,
      closeButton: true,
      action: { label: "Review", onClick: () => navigate(path) },
    });

    if (document.visibilityState !== "visible") {
      BrowserNotifications.showNotification("New report", {
        body: text,
        tag: `content-report-${data.report_id}`,
        data: { url: path },
      });
    }

    void queryClient.invalidateQueries({ queryKey: ["contentReports"] });
  });

  return null;
};
