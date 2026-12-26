import React from "react";
import { Link } from "react-router-dom";
import { Bell } from "lucide-react";
import { useInbox } from "../../lib/hooks/useInbox";
import { useActivityCount } from "../../lib/hooks/useActivityCount";
import { useOrganization } from "../../contexts/OrganizationContext";

const Badge: React.FC<{ count: number }> = ({ count }) =>
  count > 0 ? (
    <span
      className="absolute bg-parletto-plum text-off-white text-xs min-w-5 h-5 px-1 rounded-full flex items-center justify-center pointer-events-none -top-1 -right-1"
      data-inbox-unread-count
      aria-hidden="true"
    >
      {count > 99 ? "99+" : count}
    </span>
  ) : null;

const MobileBell: React.FC<{ to: string; title: string; label: string; count: number }> = ({
  to,
  title,
  label,
  count,
}) => (
  <Link
    to={to}
    className="group w-11 h-11 flex items-center justify-center text-gray-500 hover:text-gray-700 shrink-0"
    title={title}
    aria-label={label}
    data-inbox-bell
  >
    <span className="relative w-8 h-8 rounded-lg flex items-center justify-center group-hover:bg-gray-200 transition-colors">
      <Bell className="w-5 h-5" />
      <Badge count={count} />
    </span>
  </Link>
);

/**
 * The phone's bell, as Slack's: Activity, the organization's mentions,
 * thread replies and reactions, with invitations to other organizations on
 * top. Its number is unread mentions, threads with unread replies and
 * pending invitations together.
 */
const ActivityBell: React.FC<{ organizationId: number }> = ({
  organizationId,
}) => {
  const { total } = useActivityCount();
  return (
    <MobileBell
      to={`/organizations/${organizationId}/activity`}
      title="Activity"
      label={total > 0 ? `Activity, ${total} unread` : "Activity"}
      count={total}
    />
  );
};

/**
 * The notification inbox's bell in the org rail on desktop, with the number
 * of unread notifications (invitations to join another organization). Opens
 * /notifications. On phones the top bar's bell opens Activity instead, or
 * the inbox when there is no organization yet.
 */
export const InboxBell: React.FC<{ variant: "rail" | "mobile" }> = ({
  variant,
}) => {
  const { currentOrganization } = useOrganization();
  if (variant === "mobile" && currentOrganization) {
    return <ActivityBell organizationId={currentOrganization.id} />;
  }
  return <NotificationsBell variant={variant} />;
};

const NotificationsBell: React.FC<{ variant: "rail" | "mobile" }> = ({
  variant,
}) => {
  const { unreadCount } = useInbox();
  const label =
    unreadCount > 0
      ? `Notifications, ${unreadCount} unread`
      : "Notifications";

  if (variant === "mobile") {
    return (
      <MobileBell
        to="/notifications"
        title="Notifications"
        label={label}
        count={unreadCount}
      />
    );
  }

  return (
    <div className="relative group">
      <Link
        to="/notifications"
        className="relative w-12 h-12 mx-auto rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105"
        title="Notifications"
        aria-label={label}
        data-inbox-bell
      >
        <Bell className="w-6 h-6" />
        <Badge count={unreadCount} />
      </Link>
    </div>
  );
};
