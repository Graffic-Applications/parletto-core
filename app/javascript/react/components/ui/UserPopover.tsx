import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Clock, MessageCircle, X } from "lucide-react";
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
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import { BACKDROP_CLICK_GUARD_MS } from "../messages/MessageBottomSheet";

// Below Tailwind's sm, as in Message.tsx: a profile sheet there, a card above
const PHONE_LAYOUT_QUERY = "(max-width: 639.98px)";

// What the popover shows: a message author, or a row of the People
// directory
type PopoverUser = Pick<
  User,
  | "id"
  | "name"
  | "full_name"
  | "display_name"
  | "title"
  | "pronouns"
  | "time_zone"
  | "guest"
  | "bot"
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
  // On a phone a tap opens a profile sheet from the bottom, as Slack's does
  const phone = useMediaQuery(PHONE_LAYOUT_QUERY);
  const [sheetShown, setSheetShown] = useState(false);
  const openedAtRef = useRef(0);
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

  // The full name heads it, the display name under it (PCORE-981). A
  // message's user has name = the shown one and full_name; a People row
  // has name = the full name.
  const fullName = user.full_name || user.name;
  const displayName =
    user.display_name && user.display_name !== fullName
      ? user.display_name
      : null;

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

  // The sheet slides up once it is in the page
  useEffect(() => {
    if (!isVisible || !phone) {
      setSheetShown(false);
      return;
    }
    openedAtRef.current = Date.now();
    const timer = setTimeout(() => {
      setSheetShown(true);
      popoverRef.current?.focus();
    }, 10);
    return () => clearTimeout(timer);
  }, [isVisible, phone]);

  useEffect(() => {
    if (!isVisible) return;

    const handleClickOutside = (e: MouseEvent) => {
      // The sheet's backdrop closes it
      if (phone) return;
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
  }, [isVisible, openOnClick, phone]);

  // A phone's emulated hover would open it before the tap
  const handleMouseEnter = () => {
    if (!openOnClick && !phone) {
      setIsVisible(true);
    }
  };

  const handleTriggerClick = () => {
    if (phone) {
      setIsVisible(true);
    } else if (openOnClick) {
      setIsVisible((open) => !open);
    } else if (isVisible && pinnedRef.current) {
      setIsVisible(false);
    } else {
      pinnedRef.current = true;
      setIsVisible(true);
    }
  };

  const handleMouseLeave = (e: React.MouseEvent) => {
    if (openOnClick || phone || pinnedRef.current) return;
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
    if (!isVisible || phone || !popoverRef.current || !triggerRef.current) {
      return;
    }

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
  }, [isVisible, openOnClick, phone]);

  // The page column slides in with a transform, which would make it the
  // containing block of a fixed popover; the click mode opens on any row
  const portal = (popover: React.ReactElement) =>
    openOnClick ? createPortal(popover, document.body) : popover;

  const openReport = () => {
    setIsVisible(false);
    setReportOpen(true);
  };
  const toggleBlock = () => {
    setIsVisible(false);
    void (isBlocked ? blockedUsers?.unblock(user) : blockedUsers?.block(user));
  };

  // Slack's profile on a phone: a big photo, who they are and their
  // time, then Message. Clicks stop here, or they would reach the
  // trigger and the message row behind the portal.
  const profileSheet = createPortal(
    <>
      <div
        className="fixed inset-0 bg-black/50 z-50 transition-opacity duration-300"
        style={{ opacity: sheetShown ? 1 : 0 }}
        onClick={(e) => {
          e.stopPropagation();
          if (Date.now() - openedAtRef.current < BACKDROP_CLICK_GUARD_MS) return;
          setIsVisible(false);
        }}
      />
      <div
        ref={popoverRef}
        role="dialog"
        aria-modal="true"
        aria-label={user.name}
        tabIndex={-1}
        data-user-profile-sheet
        className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl z-60 max-h-[85vh] pb-safe flex flex-col outline-none transition-transform duration-300 ease-out"
        style={{ transform: sheetShown ? "translateY(0)" : "translateY(100%)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={() => setIsVisible(false)}
            className="w-11 h-11 flex items-center justify-center text-gray-400 hover:text-gray-600"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 pb-4">
          <div className="relative w-24 h-24">
            <div className="w-24 h-24 rounded-2xl bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-3xl overflow-hidden">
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
              <OnlineDot className="absolute -bottom-1 -right-1" />
            )}
          </div>
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <h3 className="text-xl font-bold text-gray-900 break-words">
              {fullName}
            </h3>
            <StatusEmoji status={status} />
            {user.guest && <GuestBadge />}
            {user.bot && <BotBadge />}
          </div>
          {displayName && (
            <div
              className="text-gray-500 text-sm break-words"
              data-testid="user-popover-display-name"
            >
              Display name: {displayName}
            </div>
          )}
          {(user.title || user.pronouns) && (
            <div className="text-gray-600 text-sm mt-0.5 break-words">
              {[user.title, user.pronouns].filter(Boolean).join(" · ")}
            </div>
          )}
          {status?.text && (
            <div
              aria-hidden="true"
              className="text-gray-700 text-sm mt-2 break-words"
            >
              {status.text}
            </div>
          )}
          {localTime && (
            <div className="flex items-center gap-2 text-gray-600 text-sm mt-2">
              <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              {localTime}
            </div>
          )}
          {user.description && (
            <p className="text-gray-700 text-sm mt-2 whitespace-pre-line break-words">
              {user.description}
            </p>
          )}
          <div className="mt-4 flex flex-col gap-2">
            {isCurrentUser && (
              <Button
                onClick={() => {
                  setIsVisible(false);
                  navigate("/user/settings/about");
                }}
                size="lg"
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
                size="lg"
                className="w-full"
              >
                <MessageCircle className="w-4 h-4 mr-2" aria-hidden="true" />
                {isCreatingDM ? "Opening..." : "Message"}
              </Button>
            )}
            {blockedUsers && !user.bot && !isCurrentUser && (
              <div className="flex gap-2">
                <Button
                  onClick={toggleBlock}
                  size="lg"
                  variant="outline"
                  className="flex-1 px-4"
                >
                  {isBlocked ? "Unblock" : "Block"}
                </Button>
                <Button
                  onClick={openReport}
                  size="lg"
                  variant="outline"
                  className="flex-1 px-4"
                >
                  Report
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>,
    document.body
  );

  return (
    <div className={`relative ${className}`} ref={triggerRef}>
      <div
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={handleTriggerClick}
      >
        {children}
      </div>
      {isVisible && phone && profileSheet}
      {isVisible &&
        !phone &&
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
                  <span className="truncate">{fullName}</span>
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
                {displayName && (
                  <div
                    className="text-gray-500 text-xs break-words"
                    data-testid="user-popover-display-name"
                  >
                    Display name: {displayName}
                  </div>
                )}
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
                  onClick={toggleBlock}
                  size="sm"
                  variant="ghost"
                  className="flex-1"
                >
                  {isBlocked ? "Unblock" : "Block"}
                </Button>
                <Button
                  onClick={openReport}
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
