import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useNotifications } from "../../contexts/NotificationsContext";
import { organizationsService } from "../services/organizations";

/** The toast and screen reader text once everything is read. */
export const ALL_CAUGHT_UP = "All caught up";

/** Shift+Esc, as in Slack and Discord. The same on every platform. */
export const markAllReadShortcutHint = {
  kbd: "⇧Esc",
  label: "Shift+Esc",
  ariaKeyShortcuts: "Shift+Escape",
};

export const isMarkAllReadShortcut = (event: KeyboardEvent): boolean =>
  event.key === "Escape" &&
  event.shiftKey &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.altKey;

/** Escape belongs to an open dialog, so the shortcut leaves it alone. */
const isDialogOpen = (): boolean =>
  !!document.querySelector(
    '[role="dialog"], [role="alertdialog"], dialog[open]'
  );

/**
 * "Mark all as read" for the current organization (PCORE-207): clears every
 * channel, DM and thread unread on the server, then the sidebar's badges.
 * Shift+Esc anywhere does the same while something is unread.
 */
export const useMarkAllRead = (
  organizationId: number | undefined,
  channelIds: number[]
) => {
  const { organizationCounts, markOrganizationRead } = useNotifications();
  const queryClient = useQueryClient();
  const [announcement, setAnnouncement] = useState("");
  const pending = useRef(false);
  const hasUnread =
    organizationId !== undefined && (organizationCounts[organizationId] ?? 0) > 0;

  const channelIdsRef = useRef(channelIds);
  channelIdsRef.current = channelIds;

  const markAllRead = useCallback(async () => {
    if (organizationId === undefined || pending.current) return;
    pending.current = true;
    setAnnouncement("");
    try {
      await organizationsService.markAllRead(organizationId);
      markOrganizationRead(organizationId, channelIdsRef.current);
      queryClient.invalidateQueries({ queryKey: ["dashboard", organizationId] });
      // The toast text is aria-hidden; the role="status" region reads it once
      toast.success(<span aria-hidden="true">{ALL_CAUGHT_UP}</span>, {
        id: "mark-all-read",
      });
      setAnnouncement(ALL_CAUGHT_UP);
    } catch {
      toast.error("Couldn't mark everything as read. Try again.");
    } finally {
      pending.current = false;
    }
  }, [organizationId, markOrganizationRead, queryClient]);

  useEffect(() => {
    if (!hasUnread) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isMarkAllReadShortcut(event)) return;
      if (isDialogOpen()) return;
      event.preventDefault();
      void markAllRead();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasUnread, markAllRead]);

  return { hasUnread, markAllRead, announcement };
};
