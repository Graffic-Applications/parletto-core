import React from "react";
import { Link } from "react-router-dom";
import { Bell } from "lucide-react";
import { useInbox } from "../../lib/hooks/useInbox";

/**
 * The notification inbox's bell, in the org rail on desktop and the top bar
 * on phones, with the number of unread notifications (invitations to join
 * another organization). Opens /notifications.
 */
export const InboxBell: React.FC<{ variant: "rail" | "mobile" }> = ({
  variant,
}) => {
  const { unreadCount } = useInbox();
  const label =
    unreadCount > 0
      ? `Notifications, ${unreadCount} unread`
      : "Notifications";
  const badge = unreadCount > 0 && (
    <span
      className="absolute bg-parletto-plum text-off-white text-xs min-w-5 h-5 px-1 rounded-full flex items-center justify-center pointer-events-none -top-1 -right-1"
      data-inbox-unread-count
      aria-hidden="true"
    >
      {unreadCount > 99 ? "99+" : unreadCount}
    </span>
  );

  if (variant === "mobile") {
    return (
      <Link
        to="/notifications"
        className="group w-11 h-11 flex items-center justify-center text-gray-500 hover:text-gray-700 shrink-0"
        title="Notifications"
        aria-label={label}
        data-inbox-bell
      >
        <span className="relative w-8 h-8 rounded-lg flex items-center justify-center group-hover:bg-gray-200 transition-colors">
          <Bell className="w-5 h-5" />
          {badge}
        </span>
      </Link>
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
        {badge}
      </Link>
    </div>
  );
};
