import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useOrganization } from "../../contexts/OrganizationContext";
import { INBOX_QUERY_KEY, useInbox } from "../../lib/hooks/useInbox";
import { inboxService, InboxNotification } from "../../lib/services/inbox";
import { Button } from "../ui";

/**
 * The user's pending invitations to other organizations, with Accept and
 * Decline right there: the Notifications page, and the top of Activity on
 * a phone. Showing them reads them all; those unread when they showed keep
 * their "New" dot until the page is left. Renders nothing without any.
 */
export const InboxInvitations: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { refreshOrganizations } = useOrganization();
  const { notifications, unreadCount } = useInbox();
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

  if (notifications.length === 0) return null;

  return (
    <ul className="space-y-3" aria-label="Invitations">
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
  );
};
