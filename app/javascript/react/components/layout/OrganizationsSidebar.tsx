import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useNotifications } from "../../contexts/NotificationsContext";
import { organizationsService } from "../../lib/services/organizations";
import { markAllReadShortcutHint } from "../../lib/hooks/useMarkAllRead";
import { useNotificationsPause } from "../../lib/hooks/useNotificationsPause";
import { useCloseOnBack } from "../../lib/hooks/useCloseOnBack";
import { formatNotificationsPausedUntil } from "../../lib/utils/notificationPausePresets";
import { useOpenKeyboardShortcuts } from "../../contexts/KeyboardShortcutsContext";
import {
  BellOff,
  CheckCheck,
  Circle,
  CircleDot,
  Keyboard,
  Moon,
  NotebookPen,
  Settings,
  Sparkles,
} from "lucide-react";
import { InboxBell } from "./InboxBell";
import { SidebarMenuButton } from "./SidebarRowMenu";
import { YouSheet } from "./YouSheet";

interface OrganizationsSidebarProps {
  /** Set only while the current organization has something unread. */
  onMarkAllRead?: () => void;
  /** Opens your DM with yourself (notes to self), beside the desktop gear
   * and in the phone menu. */
  onMessageYourself?: () => void;
  /** Reopens the organization's welcome message on the dashboard, beside the
   * desktop gear and in the phone menu; set only when it has one. */
  welcomeMessage?: { to: string };
  /** Set yourself as away / active, in the desktop avatar menu and the
   * phone menu: away is the user's presence_visible turned off. */
  manualAway?: { away: boolean; onToggle: () => void };
}

const manualAwayLabel = (away: boolean) =>
  away ? "Set yourself as active" : "Set yourself as away";

const markAllReadTitle = `Mark all as read (${markAllReadShortcutHint.label})`;

// Switching from a channel, DM, thread or the home page opens the
// conversation last opened in the other organization. Pages of the whole
// organization (mentions, saved, settings…) open the same page there.
const opensLastChannel = (path: string) => {
  const rest = path.replace(/^\/organizations\/\d+/, "");
  return (
    rest === "" ||
    rest === "/" ||
    rest === "/home" ||
    rest.startsWith("/channels/") ||
    rest.startsWith("/dms/")
  );
};

// Do not disturb: a moon on your own avatar while notifications are
// paused, by hand or by the notification schedule
const DoNotDisturbBadge: React.FC<{ label: string; small?: boolean }> = ({
  label,
  small = false,
}) => (
  <span
    role="img"
    aria-label={label}
    title={label}
    data-do-not-disturb
    className={`absolute rounded-full bg-white text-gray-600 ring-2 ring-gray-100 flex items-center justify-center pointer-events-none ${
      small ? "-bottom-1 -right-1 w-4 h-4" : "bottom-0 right-1 w-5 h-5"
    }`}
  >
    <Moon className={small ? "w-2.5 h-2.5" : "w-3 h-3"} fill="currentColor" aria-hidden="true" />
  </span>
);

export const OrganizationsSidebar: React.FC<OrganizationsSidebarProps> = ({
  onMarkAllRead,
  onMessageYourself,
  welcomeMessage,
  manualAway,
}) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { currentOrganization, organizations, switchOrganization } =
    useOrganization();
  // As in Slack: the number is the organization's mentions (and DM unread),
  // a dot is any other unread
  const { organizationCounts, organizationMentionCounts = {} } =
    useNotifications();
  const [isOwner, setIsOwner] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showYouSheet, setShowYouSheet] = useState(false);
  const closeYouSheet = useCallback(() => setShowYouSheet(false), []);
  const openKeyboardShortcuts = useOpenKeyboardShortcuts();
  // Pause notifications
  // A pause from the notification schedule can't be resumed here; the
  // bell opens the schedule instead
  const {
    pausedUntil,
    pausedBySchedule,
    resume: resumeNotifications,
  } = useNotificationsPause();
  const pausedLabel = pausedUntil
    ? formatNotificationsPausedUntil(pausedUntil, { bySchedule: pausedBySchedule })
    : null;
  // With PARLETTO_SIGNUP=invite_only the server refuses new organizations from members
  const canCreateOrganization = user?.can_create_organization !== false;

  useEffect(() => {
    const checkOwnership = async () => {
      if (!currentOrganization) {
        setIsOwner(false);
        return;
      }

      try {
        const response = await organizationsService.show(
          currentOrganization.id,
        );
        setIsOwner(response.organization.user_role === "owner");
      } catch (error) {
        console.error("Failed to check ownership:", error);
        setIsOwner(false);
      }
    };

    checkOwnership();
  }, [currentOrganization]);

  useCloseOnBack(showMobileMenu, () => setShowMobileMenu(false));

  // Close mobile menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (showMobileMenu && !target.closest("[data-mobile-org-menu]")) {
        setShowMobileMenu(false);
      }
    };

    if (showMobileMenu) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
      };
    }
  }, [showMobileMenu]);

  const handleSwitchOrganization = async (orgId: number) => {
    if (orgId === currentOrganization?.id) {
      return; // Already on this organization
    }

    try {
      const lastChannelId = await switchOrganization(orgId);

      // Preserve current route path when switching organizations
      const currentPath = location.pathname;
      let newPath: string;

      if (lastChannelId && opensLastChannel(currentPath)) {
        // From a conversation or the home page: the channel or DM last
        // opened in that organization (PCORE-619)
        newPath = `/organizations/${orgId}/channels/${lastChannelId}`;
      } else if (currentPath.startsWith("/organizations/")) {
        // Replace organization ID in path
        newPath = currentPath.replace(
          /^\/organizations\/\d+/,
          `/organizations/${orgId}`,
        );
      } else {
        // Legacy path - map to organization-scoped path
        if (currentPath === "/") {
          newPath = `/organizations/${orgId}`;
        } else if (currentPath.startsWith("/channels/")) {
          newPath = `/organizations/${orgId}${currentPath}`;
        } else if (currentPath.startsWith("/dms/")) {
          newPath = `/organizations/${orgId}${currentPath}`;
        } else if (currentPath === "/mentions") {
          newPath = `/organizations/${orgId}/mentions`;
        } else {
          // Default to organization root
          newPath = `/organizations/${orgId}`;
        }
      }

      navigate(newPath, { replace: false });
    } catch (error) {
      console.error("Failed to switch organization:", error);
    }
  };

  return (
    <>
      {/* Mobile Top Bar */}
      <div
        className="flex md:hidden bg-gray-50 border-b border-gray-200 px-4 py-0.5 items-center justify-between"
        data-mobile-org-menu
      >
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <button
            onClick={() => setShowMobileMenu(!showMobileMenu)}
            className="flex items-center gap-2 flex-1 min-w-0 min-h-11"
          >
            {currentOrganization && (
              <>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center text-off-white font-semibold text-sm shrink-0 overflow-hidden bg-parletto-plum">
                  {currentOrganization.icon_url ? (
                    <img
                      src={currentOrganization.icon_url}
                      alt={currentOrganization.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>
                      {currentOrganization.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                </div>
                <span className="text-sm font-medium text-gray-700 truncate">
                  {currentOrganization.name}
                </span>
              </>
            )}
            {pausedLabel && (
              <BellOff
                className="w-4 h-4 text-gray-500 shrink-0"
                aria-label={pausedLabel}
                role="img"
              />
            )}
            <svg
              className={`w-5 h-5 text-gray-500 transition-transform shrink-0 ${
                showMobileMenu ? "rotate-180" : ""
              }`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </button>
          {/* Organization Settings Button - every member can open it to leave */}
          {currentOrganization && (
            <Link
              to={`/organizations/${currentOrganization.id}/settings`}
              onClick={(e) => e.stopPropagation()}
              className="group w-11 h-11 flex items-center justify-end text-gray-500 hover:text-gray-700 shrink-0 -ml-4"
              title="Organization Settings"
            >
              {/* 44px hit area, widened to the left of the 32px gear */}
              <span className="w-8 h-8 rounded-lg flex items-center justify-center group-hover:bg-gray-200 transition-colors">
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                  />
                </svg>
              </span>
            </Link>
          )}
        </div>
        {/* The notification inbox: invitations to other organizations */}
        <InboxBell variant="mobile" />
        {/* You: status, pause notifications, away and Preferences */}
        <button
          type="button"
          onClick={() => {
            setShowMobileMenu(false);
            setShowYouSheet(true);
          }}
          className="group w-11 h-11 flex items-center justify-start shrink-0 -mr-3"
          title={user?.name || "You"}
          aria-label="You"
          aria-haspopup="dialog"
          data-you-button
        >
          {/* 44px hit area, widened to the right of the 32px avatar */}
          <span className="relative w-8 h-8 shrink-0">
            <span className="w-8 h-8 rounded-full flex items-center justify-center text-off-white font-semibold text-sm bg-parletto-plum group-hover:bg-parletto-plum/90 overflow-hidden transition-colors">
              {user?.photo_url ? (
                <img
                  src={user.photo_url}
                  alt={user.name || "User avatar"}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>{user?.name?.charAt(0).toUpperCase() || "U"}</span>
              )}
            </span>
            {pausedLabel && <DoNotDisturbBadge label={pausedLabel} small />}
          </span>
        </button>
      </div>
      <YouSheet
        open={showYouSheet}
        onClose={closeYouSheet}
        manualAway={manualAway}
        manualAwayLabel={manualAwayLabel}
      />

      {/* Mobile Dropdown Menu */}
      {showMobileMenu && (
        <div
          className="block md:hidden shrink-0 bg-white border-b border-gray-200 max-h-[60vh] supports-[height:100dvh]:max-h-[60dvh] overflow-y-auto overscroll-contain"
          data-mobile-org-menu
        >
          <div className="p-2 space-y-1">
            {pausedLabel && (
              <div className="flex items-center gap-3 px-3 py-2 min-h-11 rounded-lg text-gray-700">
                <span className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-gray-500">
                  <BellOff className="w-5 h-5" />
                </span>
                <span className="flex-1 text-left text-sm font-medium">
                  {pausedLabel}
                </span>
                {pausedBySchedule ? (
                  <Link
                    to="/user/settings/notifications"
                    onClick={() => setShowMobileMenu(false)}
                    className="min-h-11 px-3 flex items-center rounded-lg text-sm font-medium text-parletto-plum hover:bg-parletto-plum/10 transition-colors"
                  >
                    Schedule
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      resumeNotifications();
                      setShowMobileMenu(false);
                    }}
                    className="min-h-11 px-3 rounded-lg text-sm font-medium text-parletto-plum hover:bg-parletto-plum/10 transition-colors"
                  >
                    Resume
                  </button>
                )}
              </div>
            )}
            {manualAway && (
              <button
                type="button"
                onClick={() => {
                  manualAway.onToggle();
                  setShowMobileMenu(false);
                }}
                data-manual-away-toggle
                className="w-full flex items-center gap-3 px-3 py-2 min-h-11 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                <span className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-gray-500">
                  {manualAway.away ? (
                    <CircleDot className="w-5 h-5" />
                  ) : (
                    <Circle className="w-5 h-5" />
                  )}
                </span>
                <span className="flex-1 text-left text-sm font-medium">
                  {manualAwayLabel(manualAway.away)}
                </span>
              </button>
            )}
            {onMarkAllRead && (
              <button
                type="button"
                onClick={() => {
                  onMarkAllRead();
                  setShowMobileMenu(false);
                }}
                aria-keyshortcuts={markAllReadShortcutHint.ariaKeyShortcuts}
                className="w-full flex items-center gap-3 px-3 py-2 min-h-11 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                <span className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-gray-500">
                  <CheckCheck className="w-5 h-5" />
                </span>
                <span className="flex-1 text-left text-sm font-medium">
                  Mark all as read
                </span>
              </button>
            )}
            {onMessageYourself && (
              <button
                type="button"
                onClick={() => {
                  onMessageYourself();
                  setShowMobileMenu(false);
                }}
                className="w-full flex items-center gap-3 px-3 py-2 min-h-11 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                <span className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-gray-500">
                  <NotebookPen className="w-5 h-5" />
                </span>
                <span className="flex-1 text-left text-sm font-medium">
                  Message yourself
                </span>
              </button>
            )}
            {welcomeMessage && (
              <Link
                to={welcomeMessage.to}
                onClick={() => setShowMobileMenu(false)}
                className="w-full flex items-center gap-3 px-3 py-2 min-h-11 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                <span className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-gray-500">
                  <Sparkles className="w-5 h-5" />
                </span>
                <span className="flex-1 text-left text-sm font-medium">
                  Welcome message
                </span>
              </Link>
            )}
            {/* A tablet or phone with a keyboard has the shortcuts too */}
            <button
              type="button"
              onClick={() => {
                openKeyboardShortcuts();
                setShowMobileMenu(false);
              }}
              className="w-full flex items-center gap-3 px-3 py-2 min-h-11 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <span className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-gray-500">
                <Keyboard className="w-5 h-5" />
              </span>
              <span className="flex-1 text-left text-sm font-medium">
                Keyboard shortcuts
              </span>
            </button>
            {organizations.map((org) => {
              const isActive = currentOrganization?.id === org.id;
              const unreadCount = organizationCounts[org.id] || 0;
              const mentionCount = organizationMentionCounts[org.id] || 0;

              return (
                <button
                  key={org.id}
                  onClick={() => {
                    handleSwitchOrganization(org.id);
                    setShowMobileMenu(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-colors ${
                    isActive
                      ? "bg-parletto-plum/10 text-parletto-plum"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center text-off-white font-semibold text-sm shrink-0 overflow-hidden ${
                      isActive ? "bg-parletto-plum" : "bg-gray-400"
                    }`}
                  >
                    {org.icon_url ? (
                      <img
                        src={org.icon_url}
                        alt={org.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{org.name.charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                  <span className="flex-1 text-left text-sm font-medium truncate">
                    {org.name}
                  </span>
                  {mentionCount > 0 ? (
                    <span className="bg-parletto-plum text-off-white text-xs px-2 py-0.5 rounded-full shrink-0">
                      {mentionCount > 99 ? "99+" : mentionCount}
                      <span className="sr-only">
                        {mentionCount === 1 ? " mention" : " mentions"}
                      </span>
                    </span>
                  ) : (
                    unreadCount > 0 && (
                      <span
                        data-organization-unread-dot
                        className="w-2 h-2 rounded-full bg-parletto-plum shrink-0"
                      >
                        <span className="sr-only">Unread messages</span>
                      </span>
                    )
                  )}
                </button>
              );
            })}

            {/* Add Organization Button (sticky so it stays reachable when the list scrolls) */}
            {canCreateOrganization && (
              <Link
                to="/onboarding/organizations/create"
                onClick={() => setShowMobileMenu(false)}
                className="sticky bottom-0 bg-white w-full flex items-center gap-3 px-3 py-2 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors border-2 border-dashed border-gray-300"
              >
                <div className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0">
                  <svg
                    className="w-6 h-6 text-gray-500"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M12 6v6m0 0v6m0-6h6m-6 0H6"
                    />
                  </svg>
                </div>
                <span className="text-sm font-medium">
                  Create new organization
                </span>
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-16 bg-gray-50 text-gray-700 flex-col shrink-0 border-r border-gray-200 relative overflow-hidden">
        <div className="flex-1 overflow-y-auto py-2 space-y-2 overflow-x-hidden">
          {organizations.map((org) => {
            const isActive = currentOrganization?.id === org.id;
            const unreadCount = organizationCounts[org.id] || 0;
            const mentionCount = organizationMentionCounts[org.id] || 0;

            return (
              <div key={org.id} className="group relative flex justify-center">
                <button
                  onClick={() => handleSwitchOrganization(org.id)}
                  className={`w-12 h-12 rounded-lg flex items-center justify-center text-off-white font-semibold text-sm transition-all duration-200 hover:scale-105 cursor-pointer overflow-hidden relative ${
                    isActive
                      ? "bg-parletto-plum ring-2 ring-parletto-plum/30"
                      : "bg-gray-400 hover:bg-gray-500"
                  }`}
                  title={org.name}
                >
                  {org.icon_url ? (
                    <img
                      src={org.icon_url}
                      alt={org.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{org.name.charAt(0).toUpperCase()}</span>
                  )}
                </button>
                {mentionCount > 0 ? (
                  <span
                    className="absolute bg-parletto-plum text-off-white text-xs w-5 h-5 rounded-full flex items-center justify-center z-10 pointer-events-none -top-1 right-0"
                    id={`badge-organization-${org.id}`}
                  >
                    {mentionCount > 99 ? "99+" : mentionCount}
                    <span className="sr-only">
                      {mentionCount === 1 ? " mention" : " mentions"}
                    </span>
                  </span>
                ) : (
                  unreadCount > 0 && (
                    <span
                      className="absolute bg-parletto-plum w-2.5 h-2.5 rounded-full ring-2 ring-gray-50 z-10 pointer-events-none top-0 right-1"
                      id={`dot-organization-${org.id}`}
                      data-organization-unread-dot
                    >
                      <span className="sr-only">Unread messages</span>
                    </span>
                  )
                )}
              </div>
            );
          })}

          {/* Add Organization Button */}
          {canCreateOrganization && (
            <div className="relative group">
              <Link
                to="/onboarding/organizations/create"
                className="w-12 h-12 mx-auto rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105 border-2 border-dashed border-gray-300 hover:border-gray-400"
                title="Create new organization"
              >
                <svg
                  className="w-6 h-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M12 6v6m0 0v6m0-6h6m-6 0H6"
                  />
                </svg>
              </Link>
            </div>
          )}
        </div>

        {/* Bottom section with user menu and settings */}
        <div className="border-t border-gray-200 p-2 space-y-2">
          {/* The notification inbox: invitations to other organizations */}
          <InboxBell variant="rail" />
          {/* Mark all as read, beside the settings link */}
          {onMarkAllRead && (
            <div className="relative group">
              <button
                type="button"
                onClick={onMarkAllRead}
                className="w-12 h-12 mx-auto rounded-lg flex flex-col items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105 cursor-pointer"
                title={markAllReadTitle}
                aria-label="Mark all as read"
                aria-keyshortcuts={markAllReadShortcutHint.ariaKeyShortcuts}
              >
                <CheckCheck className="w-6 h-6" />
                <kbd
                  aria-hidden="true"
                  className="text-[9px] leading-none font-mono text-gray-400"
                >
                  {markAllReadShortcutHint.kbd}
                </kbd>
              </button>
            </div>
          )}
          {/* Notifications paused: click to resume, or to open the
              schedule that paused them */}
          {pausedLabel && pausedBySchedule && (
            <div className="relative group">
              <Link
                to="/user/settings/notifications"
                className="w-12 h-12 mx-auto rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105"
                title={pausedLabel}
                aria-label={pausedLabel}
                data-notifications-paused
              >
                <BellOff className="w-6 h-6" />
              </Link>
            </div>
          )}
          {pausedLabel && !pausedBySchedule && (
            <div className="relative group">
              <button
                type="button"
                onClick={resumeNotifications}
                className="w-12 h-12 mx-auto rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105 cursor-pointer"
                title={`${pausedLabel}. Click to resume.`}
                aria-label={`${pausedLabel}. Resume`}
                data-notifications-paused
              >
                <BellOff className="w-6 h-6" />
              </button>
            </div>
          )}
          {/* Your DM with yourself, Slack's notes to self */}
          {onMessageYourself && (
            <div className="relative group">
              <button
                type="button"
                onClick={onMessageYourself}
                className="w-12 h-12 mx-auto rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105 cursor-pointer"
                title="Message yourself"
                aria-label="Message yourself"
              >
                <NotebookPen className="w-6 h-6" />
              </button>
            </div>
          )}
          {/* The welcome message, reopened on the dashboard */}
          {welcomeMessage && (
            <div className="relative group">
              <Link
                to={welcomeMessage.to}
                className="w-12 h-12 mx-auto rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105"
                title="Welcome message"
                aria-label="Welcome message"
              >
                <Sparkles className="w-6 h-6" />
              </Link>
            </div>
          )}
          {/* Organization Settings Link - every member can open it to leave */}
          {currentOrganization && (
            <div className="relative group">
              <Link
                to={`/organizations/${currentOrganization.id}/settings/${
                  isOwner ? "details" : "membership"
                }`}
                className="w-12 h-12 mx-auto rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-700 hover:bg-gray-200 transition-all duration-200 hover:scale-105"
                title="Organization Settings"
              >
                <svg
                  className="w-6 h-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                  />
                </svg>
              </Link>
            </div>
          )}

          {/* User Avatar: the user menu, with away / active and Preferences */}
          <div className="relative group">
            <SidebarMenuButton
              label="User menu"
              side="right"
              className="w-12 h-12 mx-auto rounded-full flex items-center justify-center text-off-white font-semibold text-sm transition-all duration-200 hover:scale-105 bg-parletto-plum hover:bg-parletto-plum/90 overflow-hidden cursor-pointer"
              items={[
                ...(manualAway
                  ? [
                      {
                        label: manualAwayLabel(manualAway.away),
                        icon: manualAway.away ? CircleDot : Circle,
                        onSelect: manualAway.onToggle,
                      },
                    ]
                  : []),
                {
                  label: "Preferences",
                  icon: Settings,
                  onSelect: () => navigate("/user/settings"),
                },
              ]}
            >
              {user?.photo_url ? (
                <img
                  src={user.photo_url}
                  alt={user.name || "User avatar"}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>{user?.name?.charAt(0).toUpperCase() || "U"}</span>
              )}
            </SidebarMenuButton>
            {pausedLabel && <DoNotDisturbBadge label={pausedLabel} />}
          </div>
        </div>
      </aside>
    </>
  );
};
