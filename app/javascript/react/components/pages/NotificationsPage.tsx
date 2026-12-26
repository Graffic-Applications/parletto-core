import React from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bell } from "lucide-react";
import { INBOX_QUERY_KEY, useInbox } from "../../lib/hooks/useInbox";
import { PullToRefresh } from "../ui/PullToRefresh";
import { refreshScreen } from "../layout/ForegroundRefresher";
import { InboxInvitations } from "./InboxInvitations";

/**
 * The notification inbox, /notifications: the bell in the org rail, and
 * where the push for an invitation opens. Lists the user's pending
 * invitations to other organizations, from any organization or none, with
 * Accept and Decline right there (InboxInvitations).
 */
export const NotificationsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { notifications, isLoading } = useInbox();

  return (
    <PullToRefresh
      onRefresh={() => refreshScreen(queryClient, [INBOX_QUERY_KEY])}
      className="h-full flex-1 flex flex-col bg-gray-50 overflow-y-auto"
    >
      <div className="w-full max-w-xl mx-auto p-4 md:p-8">
        <div className="flex items-center gap-2 mb-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded p-2 -ml-2 text-gray-500 hover:text-parletto-plum hover:bg-gray-100 transition-colors"
            aria-label="Back to Parletto"
            title="Back to Parletto"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-lg font-semibold text-gray-900">Notifications</h1>
        </div>

        {isLoading ? (
          <div className="text-gray-600 text-sm">Loading...</div>
        ) : notifications.length === 0 ? (
          <div
            className="flex flex-col items-center text-center gap-3 py-16 text-gray-500"
            data-inbox-empty
          >
            <Bell className="w-8 h-8" />
            <p className="text-sm">
              You're all caught up. Invitations to join other organizations
              show up here.
            </p>
          </div>
        ) : (
          <InboxInvitations />
        )}
      </div>
    </PullToRefresh>
  );
};
