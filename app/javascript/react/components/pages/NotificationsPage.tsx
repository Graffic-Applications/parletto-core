import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Bell } from "lucide-react";
import { useOrganization } from "../../contexts/OrganizationContext";
import { INBOX_QUERY_KEY, useInbox } from "../../lib/hooks/useInbox";
import { inboxService, InboxNotification } from "../../lib/services/inbox";
import { Button } from "../ui";
import { PullToRefresh } from "../ui/PullToRefresh";
import { refreshScreen } from "../layout/ForegroundRefresher";

/**
 * The notification inbox, /notifications: the bell in the org rail, and
 * where the push for an invitation opens. Lists the user's pending
 * invitations to other organizations, from any organization or none, with
 * Accept and Decline right there. Opening it reads them all; those unread
 * when it opened keep their "New" dot until it is left.
 */
export const NotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { refreshOrganizations } = useOrganization();
  const { notifications, unreadCount, isLoading } = useInbox();
  const [newIds, setNewIds] = useState<Set<number>>(new Set());
  const [busyId, setBusyId] = useState<number | null>(null);
  const markingRef = useRef(false);

  // The toasts InboxNotifier showed for them are answered here
  useEffect(() => {
    notifications.forEach((n) =>
      toast.dismiss(`invitation-${n.invitation.id}`),
    );
  }, [notifications]);

  // Read everything listed, once per batch of unread ones
  useEffect(() => {
    if (unreadCount === 0 || markingRef.current) return;
    markingRef.current = true;
    setNewIds(
      (current) =>
        new Set([
          ...current,
          ...notifications.filter((n) => !n.read).map((n) => n.id),
        ]),
    );
    inboxService
      .markRead()
      .then(() =>
        queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY }),
      )
      .catch((error) =>
        console.error("Failed to mark notifications read:", error),
      )
      .finally(() => {
        markingRef.current = false;
      });
  }, [unreadCount, notifications, queryClient]);

  const errorText = (error: unknown) => {
    const errors = (error as { errors?: string | string[] })?.errors;
    if (Array.isArray(errors)) return errors.join(", ");
    return typeof errors === "string"
      ? errors
      : "Something went wrong. Try again.";
  };

  const handleAccept = async (notification: InboxNotification) => {
    setBusyId(notification.id);
    try {
      const response = await inboxService.accept(notification.id);
      sessionStorage.setItem(
        "current_organization_id",
        String(response.organization.id),
      );
      await refreshOrganizations();
      toast.success(response.message);
      navigate(response.redirect_url);
    } catch (error) {
      toast.error(errorText(error));
      void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
    } finally {
      setBusyId(null);
    }
  };

  const handleDecline = async (notification: InboxNotification) => {
    setBusyId(notification.id);
    try {
      await inboxService.decline(notification.id);
      toast(
        `Declined the invitation to ${notification.invitation.organization.name}`,
      );
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusyId(null);
      void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
    }
  };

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
          <ul className="space-y-3" aria-label="Notifications">
            {notifications.map((notification) => {
              const { organization, invited_by_name, role } =
                notification.invitation;
              const busy = busyId === notification.id;
              return (
                <li
                  key={notification.id}
                  className="bg-white border border-gray-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center gap-3"
                  data-inbox-notification={notification.id}
                >
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <div className="w-10 h-10 rounded-lg flex items-center justify-center text-off-white font-semibold text-sm shrink-0 bg-parletto-plum">
                      {organization.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-gray-900">
                        {newIds.has(notification.id) && (
                          <span
                            className="inline-block w-2 h-2 rounded-full bg-parletto-plum mr-2 align-middle"
                            data-inbox-new
                          >
                            <span className="sr-only">New: </span>
                          </span>
                        )}
                        {invited_by_name
                          ? `${invited_by_name} invited you`
                          : "You were invited"}{" "}
                        to join{" "}
                        <span className="font-semibold">
                          {organization.name}
                        </span>
                        {role === "guest" ? " as a guest" : ""}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {organization.member_count} member
                        {organization.member_count !== 1 ? "s" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2 shrink-0 sm:justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => handleDecline(notification)}
                    >
                      Decline
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => handleAccept(notification)}
                    >
                      Accept
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </PullToRefresh>
  );
};
