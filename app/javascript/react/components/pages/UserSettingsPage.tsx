import React, { useState } from "react";
import { useLocation } from "react-router-dom";
import { UserSettingsForm } from "../forms/UserSettingsForm";
import { UserSettingsNotificationsPage } from "./UserSettingsNotificationsPage";
import { UserSettingsAppearancePage } from "./UserSettingsAppearancePage";
import { UserSettingsBlockedPage } from "./UserSettingsBlockedPage";
import { SidebarLayout, SidebarConfig } from "../layout/SidebarLayout";
import {
  Ban,
  Bell,
  Keyboard,
  User,
  LogOut,
  MessageSquareText,
  Palette,
} from "lucide-react";
import { createBackButtonConfig } from "../../lib/utils/backButtonConfig";
import { getCSRFToken } from "../../lib/utils/csrf";
import { useOpenKeyboardShortcuts } from "../../contexts/KeyboardShortcutsContext";
import { useAuth } from "../../contexts/AuthContext";
import { clearUserDrafts } from "../../lib/utils/drafts";
import { clearUserPendingMessages } from "../../lib/pendingMessages";
import { clearUserRecentSearches } from "../../lib/utils/recentSearches";
import { clearOrganizationCache } from "../../lib/utils/organizationCache";
import { setSigningOut } from "../../lib/utils/signedOut";
import { SendFeedbackDialog } from "../dialogs/SendFeedbackDialog";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import { PULL_TO_REFRESH_QUERY } from "../ui/PullToRefresh";

export const UserSettingsPage: React.FC = () => {
  const location = useLocation();
  const openKeyboardShortcuts = useOpenKeyboardShortcuts();
  const { user } = useAuth();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const isNotificationsPage =
    location.pathname === "/user/settings/notifications";
  const isAppearancePage = location.pathname === "/user/settings/appearance";
  const isBlockedPage = location.pathname === "/user/settings/blocked";
  const isAboutPage =
    location.pathname === "/user/settings" ||
    location.pathname === "/user/settings/about";

  // On mobile, only show content when on a specific settings sub-page
  // On desktop, always show content
  // This matches the pattern used in Layout.tsx for channels
  const shouldShowContent = location.pathname !== "/user/settings";
  const phone = useMediaQuery(PULL_TO_REFRESH_QUERY);

  // Parletto.full_version and Parletto.report_problem_url, rendered on
  // <body> by the React layout.
  const version = document.body.dataset.parlettoVersion;
  const reportProblemUrl = document.body.dataset.reportProblemUrl;

  const config: SidebarConfig = {
    navLabel: "Account settings",
    ...createBackButtonConfig("/"),
    sections: [
      {
        title: "Settings",
        items: [
          {
            icon: User,
            label: "About Me",
            to: "/user/settings/about",
            // /user/settings opens About Me beside the list on a desktop; on
            // a phone it is the list alone, so no row is the current page
            isActive: (pathname) =>
              (pathname === "/user/settings" && !phone) ||
              pathname === "/user/settings/about",
          },
          {
            icon: Bell,
            label: "Notifications",
            to: "/user/settings/notifications",
            isActive: (pathname) => pathname === "/user/settings/notifications",
          },
          {
            icon: Palette,
            label: "Appearance",
            to: "/user/settings/appearance",
            isActive: (pathname) => pathname === "/user/settings/appearance",
          },
          {
            icon: Ban,
            label: "Blocked people",
            to: "/user/settings/blocked",
            isActive: (pathname) => pathname === "/user/settings/blocked",
          },
        ],
      },
    ],
    footer: (
      <>
        {/* The same dialog as "?" */}
        <button
          type="button"
          onClick={openKeyboardShortcuts}
          aria-keyshortcuts="?"
          className="w-full flex items-center py-2 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-md transition-colors border-0 bg-transparent cursor-pointer"
        >
          <Keyboard className="w-5 h-5 mr-3" />
          Keyboard shortcuts
        </button>
        <button
          type="button"
          onClick={() => setFeedbackOpen(true)}
          className="w-full flex items-center py-2 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-md transition-colors border-0 bg-transparent cursor-pointer"
        >
          <MessageSquareText className="w-5 h-5 mr-3" />
          Send feedback
        </button>
        <form
          action="/logout"
          method="post"
          onSubmit={async (e) => {
            e.preventDefault();
            setSigningOut(true);
            // The next person on this browser must not see them
            if (user) clearUserDrafts(user.id);
            if (user) clearUserPendingMessages(user.id);
            if (user) clearUserRecentSearches(user.id);
            if (user) clearOrganizationCache(user.id);
            const formData = new FormData();
            formData.append("_method", "delete");
            formData.append("authenticity_token", getCSRFToken());

            await fetch("/logout", {
              method: "POST",
              body: formData,
              credentials: "same-origin",
            });

            window.location.href = "/login";
          }}
          className="w-full"
        >
          <button
            type="submit"
            className="w-full flex items-center py-2 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-md transition-colors border-0 bg-transparent cursor-pointer"
          >
            <LogOut className="w-5 h-5 mr-3" />
            Logout
          </button>
        </form>
        {(version || reportProblemUrl) && (
          <div className="py-2 space-y-1 text-xs text-gray-500">
            {version && <p>Parletto v{version}</p>}
            {reportProblemUrl && (
              <p>
                <a
                  href={reportProblemUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  // On a phone a 44px tall tap area, over the version line
                  // above and the footer's padding below
                  className="relative text-gray-500 underline hover:text-gray-900 after:absolute after:-inset-y-4 after:inset-x-0 md:after:hidden"
                >
                  Report a problem
                </a>
              </p>
            )}
          </div>
        )}
      </>
    ),
  };

  return (
    <>
      <SidebarLayout
        config={config}
        shouldShowContent={() => shouldShowContent}
      >
        {/* scroll-pb: a field scrolled to on focus clears the phone's sticky Save bar */}
        <div className="flex-1 overflow-y-auto bg-white scroll-pb-20 md:scroll-pb-0">
          {isNotificationsPage ? (
            <UserSettingsNotificationsPage />
          ) : isAppearancePage ? (
            <UserSettingsAppearancePage />
          ) : isBlockedPage ? (
            <UserSettingsBlockedPage />
          ) : isAboutPage ? (
            <UserSettingsForm />
          ) : null}
        </div>
      </SidebarLayout>
      {/* Outside the layout: on a phone the menu alone has no content pane */}
      <SendFeedbackDialog
        isOpen={feedbackOpen}
        onClose={() => setFeedbackOpen(false)}
      />
    </>
  );
};
