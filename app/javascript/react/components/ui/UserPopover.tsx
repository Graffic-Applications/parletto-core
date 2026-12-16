import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useAuth } from "../../contexts/AuthContext";
import { usePresence } from "../../contexts/PresenceContext";
import { User } from "../../types";
import { Button } from "./Button";
import { OnlineDot } from "./OnlineDot";
import { StatusEmoji } from "./StatusEmoji";
import { GuestBadge } from "./GuestBadge";
import { BotBadge } from "./BotBadge";
import { channelsService } from "../../lib/services/channels";
import { useCloseOnBack } from "../../lib/hooks/useCloseOnBack";
import { useBlockedUsers } from "../../contexts/BlockedUsersContext";
import { ReportDialog } from "../dialogs/ReportDialog";
import { browserTimeZone, localTimeLine } from "../../lib/utils/localTime";

// What the popover shows: a message author, or a row of the People
// directory
type PopoverUser = Pick<
  User,
  "id" | "name" | "title" | "pronouns" | "time_zone" | "guest" | "bot"
> & {
  photo_url?: string | null;
  description?: string | null;
};

interface UserPopoverProps {
  user: PopoverUser;
  children: React.ReactNode;
  /**
   * Opens on click (or Enter on a focused child button) instead of hover,
   * below the trigger, and stays open until a click outside or Escape. The
   * People directory's rows, which phones can tap too.
   */
  openOnClick?: boolean;
  /**
   * Shows "Send direct message". A bot in the People directory
   * has it only when you share a channel with it.
   */
  canMessage?: boolean;
  className?: string;
}

// Closes the popover that is open, so opening another replaces it
let closeOpenPopover: (() => void) | null = null;

export const UserPopover: React.FC<UserPopoverProps> = ({
  user,
  children,
  openOnClick = false,
  canMessage = true,
  className = "inline-block",
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [isCreatingDM, setIsCreatingDM] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  // Hover mode: a click on the trigger pins the popover open until the
  // next click on it, a click outside or Escape. A tap on a phone, where
  // the emulated hover has already opened it, pins it the same way.
  const pinnedRef = useRef(false);
  const navigate = useNavigate();
  const { currentOrganization } = useOrganization();
  const { user: currentUser } = useAuth();
  const { isOnline, statusFor } = usePresence();
  const status = statusFor(user.id);
  // Report and Block: not for bots, which owners manage
  const blockedUsers = useBlockedUsers();
  const isBlocked = blockedUsers?.isBlocked(user.id) ?? false;
  const [reportOpen, setReportOpen] = useState(false);
  // Their clock, ticking while the popover is open
  const [now, setNow] = useState(() => new Date());
  const localTime = localTimeLine(
    user.time_zone,
    currentUser?.time_zone ?? browserTimeZone(),
    now
  );

  // Your own popover: the same card, with "Edit profile" in place of
  // the direct message, Block and Report
  const isCurrentUser = currentUser?.id === user.id;

  useCloseOnBack(isVisible, () => setIsVisible(false));

  useEffect(() => {
    if (!isVisible) {
      pinnedRef.current = false;
      return;
    }
    const close = () => setIsVisible(false);
    if (closeOpenPopover) closeOpenPopover();
    closeOpenPopover = close;
    return () => {
      if (closeOpenPopover === close) closeOpenPopover = null;
    };
  }, [isVisible]);

  useEffect(() => {
    if (!isVisible) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        triggerRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setIsVisible(false);
      }
    };

    // Small delay to allow mouse to move from trigger to popover
    const timeoutId = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
    }, 100);

    // Escape closes only the popover (an open thread stays open). Focus in
    // it goes back to the name or avatar that opened it.
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      const active = document.activeElement;
      if (active && popoverRef.current?.contains(active)) {
        triggerRef.current
          ?.querySelector<HTMLElement>("button, a[href], [tabindex]")
          ?.focus();
      }
      setIsVisible(false);
    };
    document.addEventListener("keydown", handleEscape);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isVisible, openOnClick]);

  const handleMouseEnter = () => {
    if (!openOnClick) {
      setIsVisible(true);
    }
  };

  const handleTriggerClick = () => {
    if (openOnClick) {
      setIsVisible((open) => !open);
    } else if (isVisible && pinnedRef.current) {
      setIsVisible(false);
    } else {
      pinnedRef.current = true;
      setIsVisible(true);
    }
  };

  const handleMouseLeave = (e: React.MouseEvent) => {
    if (openOnClick || pinnedRef.current) return;
    // Check if mouse is moving to popover
    const relatedTarget = e.relatedTarget as Node;
    if (
      popoverRef.current &&
      relatedTarget &&
      popoverRef.current.contains(relatedTarget)
    ) {
      return; // Mouse is moving to popover, keep it visible
    }
    // Small delay to allow mouse to move from trigger to popover
    setTimeout(() => {
      if (
        !pinnedRef.current &&
        popoverRef.current &&
        !popoverRef.current.matches(":hover") &&
        triggerRef.current &&
        !triggerRef.current.matches(":hover")
      ) {
        setIsVisible(false);
      }
    }, 100);
  };

  const handleSendDM = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!currentUser || !currentOrganization || isCurrentUser) return;

    setIsCreatingDM(true);
    try {
      // Check if DM channel already exists
      const memberIds = [currentUser.id, user.id];
      const checkResponse = await channelsService.checkExistingDM(memberIds);

      if (checkResponse.exists && checkResponse.channel_id) {
        // Navigate to existing DM channel
        navigate(
          `/organizations/${currentOrganization.id}/channels/${checkResponse.channel_id}`
        );
      } else {
        // Navigate to new DM page with user pre-selected
        navigate(`/organizations/${currentOrganization.id}/dms/new`, {
          state: { selectedUserId: user.id },
        });
      }
    } catch (error) {
      console.error("Failed to open DM:", error);
      // Fallback: navigate to new DM page
      navigate(`/organizations/${currentOrganization.id}/dms/new`, {
        state: { selectedUserId: user.id },
      });
    } finally {
      setIsCreatingDM(false);
      setIsVisible(false);
    }
  };

  useEffect(() => {
    if (!isVisible) return;
    setNow(new Date());
    const interval = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(interval);
  }, [isVisible]);

  // Calculate popover position
  useEffect(() => {
    if (!isVisible || !popoverRef.current || !triggerRef.current) return;

    // Use requestAnimationFrame to ensure popover is rendered before calculating position
    requestAnimationFrame(() => {
      if (!popoverRef.current || !triggerRef.current) return;

      const triggerRect = triggerRef.current.getBoundingClientRect();
      const popover = popoverRef.current;
      const popoverRect = popover.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      if (openOnClick) {
        // Under the row, kept on screen; above it near the bottom
        const below = triggerRect.bottom + 4;
        const top =
          below + popoverRect.height > viewportHeight
            ? Math.max(8, triggerRect.top - popoverRect.height - 4)
            : below;
        const left = Math.max(
          8,
          Math.min(triggerRect.left + 12, viewportWidth - popoverRect.width - 8)
        );
        popover.style.position = "fixed";
        popover.style.top = `${top}px`;
        popover.style.left = `${left}px`;
        return;
      }

      // Position popover directly to the right of the trigger, aligned to top
      const top = triggerRect.top;
      const left = triggerRect.right + 12; // 12px gap

      // Adjust if popover would go off screen
      let finalLeft = left;
      let finalTop = top;

      // If popover would go off right edge, show on left side instead
      if (left + popoverRect.width > viewportWidth) {
        finalLeft = triggerRect.left - popoverRect.width - 12;
      }

      // If popover would go off bottom, align to bottom of trigger
      if (top + popoverRect.height > viewportHeight) {
        finalTop = Math.max(8, viewportHeight - popoverRect.height - 8);
      }

      // If popover would go off top, align to top of viewport
      if (top < 0) {
        finalTop = 8;
      }

      popover.style.position = "fixed";
      popover.style.top = `${finalTop}px`;
      popover.style.left = `${finalLeft}px`;
    });
  }, [isVisible, openOnClick]);

  // The page column slides in with a transform, which would make it the
  // containing block of a fixed popover; the click mode opens on any row
  const portal = (popover: React.ReactElement) =>
    openOnClick ? createPortal(popover, document.body) : popover;

  return (
    <div className={`relative ${className}`} ref={triggerRef}>
      <div
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={handleTriggerClick}
      >
        {children}
      </div>
      {isVisible &&
        portal(
          <div
            ref={popoverRef}
            className="bg-white border border-gray-200 rounded-lg shadow-lg p-4 z-[9999] min-w-[240px] max-w-[320px]"
            role={openOnClick ? "dialog" : undefined}
            aria-label={openOnClick ? user.name : undefined}
            onMouseEnter={openOnClick ? undefined : () => setIsVisible(true)}
            onMouseLeave={
              openOnClick
                ? undefined
                : () => {
                    if (!pinnedRef.current) setIsVisible(false);
                  }
            }
            style={{ position: "fixed" }}
          >
            <div className="flex items-start gap-3 mb-3">
              <div className="relative shrink-0">
                <div className="w-12 h-12 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm overflow-hidden">
                  {user.photo_url ? (
                    <img
                      src={user.photo_url}
                      alt={user.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{user.name?.charAt(0).toUpperCase() || "U"}</span>
                  )}
                </div>
                {!user.bot && isOnline(user.id) && (
                  <OnlineDot className="absolute bottom-0 right-0" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 font-semibold text-gray-900 text-sm">
                  <span className="truncate">{user.name}</span>
                  {user.pronouns && (
                    <span
                      className="shrink-0 font-normal text-gray-500 text-xs"
                      data-testid="user-popover-pronouns"
                    >
                      {user.pronouns}
                    </span>
                  )}
                  <StatusEmoji status={status} />
                  {user.guest && <GuestBadge />}
                  {user.bot && <BotBadge />}
                </div>
                {/* Title and pronouns, nothing when blank */}
                {user.title && (
                  <div
                    className="text-gray-600 text-xs mt-0.5 break-words"
                    data-testid="user-popover-title"
                  >
                    {user.title}
                  </div>
                )}
                {/* Screen readers already hear it from StatusEmoji */}
                {status?.text && (
                  <div
                    aria-hidden="true"
                    className="text-gray-700 text-xs mt-1 break-words"
                    data-testid="user-popover-status"
                  >
                    {status.text}
                  </div>
                )}
                {user.description && (
                  <div className="text-gray-600 text-xs mt-1 line-clamp-2">
                    {user.description}
                  </div>
                )}
                {localTime && (
                  <div
                    className="text-gray-600 text-xs mt-1"
                    data-testid="user-popover-local-time"
                  >
                    {localTime}
                  </div>
                )}
              </div>
            </div>
            {isCurrentUser && (
              <Button
                onClick={(e: React.MouseEvent) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsVisible(false);
                  navigate("/user/settings/about");
                }}
                size="sm"
                variant="outline"
                className="w-full"
              >
                Edit profile
              </Button>
            )}
            {canMessage && !isCurrentUser && (
              <Button
                onClick={handleSendDM}
                disabled={isCreatingDM}
                size="sm"
                variant="outline"
                className="w-full"
              >
                {isCreatingDM ? "Opening..." : "Send direct message"}
              </Button>
            )}
            {blockedUsers && !user.bot && !isCurrentUser && (
              <div className="flex gap-2 mt-2">
                <Button
                  onClick={() => {
                    setIsVisible(false);
                    void (isBlocked
                      ? blockedUsers.unblock(user)
                      : blockedUsers.block(user));
                  }}
                  size="sm"
                  variant="ghost"
                  className="flex-1"
                >
                  {isBlocked ? "Unblock" : "Block"}
                </Button>
                <Button
                  onClick={() => {
                    setIsVisible(false);
                    setReportOpen(true);
                  }}
                  size="sm"
                  variant="ghost"
                  className="flex-1"
                >
                  Report
                </Button>
              </div>
            )}
          </div>
        )}
      {reportOpen && (
        <ReportDialog
          isOpen={reportOpen}
          onClose={() => setReportOpen(false)}
          user={user}
        />
      )}
    </div>
  );
};
