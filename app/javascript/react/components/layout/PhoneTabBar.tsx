import React from "react";
import { Link } from "react-router-dom";
import { Bell, House, MessageCircle } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useActivityCount } from "../../lib/hooks/useActivityCount";

export type PhoneTab = "home" | "dms" | "activity";

interface PhoneTabBarProps {
  organizationId: number;
  // The screen showing, whose tab is current
  active: PhoneTab;
  // The organization's unread, shown on Home from the other tabs
  homeUnread: number;
  // Whether the user set themselves as away
  away?: boolean;
  onOpenYou: () => void;
}

const tabClassName = (active: boolean) =>
  `flex-1 flex flex-col items-center justify-center gap-0.5 min-w-0 text-[0.6875rem] leading-none font-medium cursor-pointer transition-colors ${
    active ? "text-parletto-plum" : "text-gray-500 hover:text-gray-700"
  }`;

const TabBadge: React.FC<{ count: number; label: string }> = ({ count, label }) =>
  count > 0 ? (
    <span
      className="absolute -top-1.5 left-1/2 ml-1 bg-parletto-plum text-off-white text-xs min-w-5 h-5 px-1 rounded-full flex items-center justify-center ring-2 ring-white pointer-events-none"
      data-tab-badge
    >
      {count > 99 ? "99+" : count}
      <span className="sr-only"> {label}</span>
    </span>
  ) : null;

/**
 * Slack's bottom tab bar on a phone (PCORE-878): Home (the channel list),
 * DMs, Activity and You (the You sheet). Layout shows it only on those
 * screens, never inside a conversation or under a sheet, and never from md up.
 */
export const PhoneTabBar: React.FC<PhoneTabBarProps> = ({
  organizationId,
  active,
  homeUnread,
  away = false,
  onOpenYou,
}) => {
  const { user } = useAuth();
  const activity = useActivityCount().total;
  const base = `/organizations/${organizationId}`;

  const tabs: {
    tab: PhoneTab;
    to: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge: number;
    badgeLabel: string;
  }[] = [
    {
      tab: "home",
      to: base,
      label: "Home",
      icon: House,
      badge: active === "home" ? 0 : homeUnread,
      badgeLabel: homeUnread === 1 ? "unread message" : "unread messages",
    },
    {
      tab: "dms",
      to: `${base}/dms`,
      label: "DMs",
      icon: MessageCircle,
      badge: 0,
      badgeLabel: "",
    },
    {
      tab: "activity",
      to: `${base}/activity`,
      label: "Activity",
      icon: Bell,
      badge: activity,
      badgeLabel: "unread",
    },
  ];

  return (
    <nav
      aria-label="Tabs"
      data-phone-tab-bar
      className="md:hidden shrink-0 bg-white border-t border-gray-200 pb-safe"
    >
      <div className="flex h-[3.0625rem]">
        {tabs.map(({ tab, to, label, icon: Icon, badge, badgeLabel }) => (
          <Link
            key={tab}
            to={to}
            replace={tab !== "home" && active !== "home"}
            aria-current={active === tab ? "page" : undefined}
            data-phone-tab={tab}
            className={tabClassName(active === tab)}
          >
            <span className="relative">
              <Icon className="w-6 h-6" aria-hidden="true" />
              <TabBadge count={badge} label={badgeLabel} />
            </span>
            {label}
          </Link>
        ))}
        <button
          type="button"
          onClick={onOpenYou}
          aria-haspopup="dialog"
          data-phone-tab="you"
          className={tabClassName(false)}
        >
          <span className="relative w-6 h-6">
            <span className="w-6 h-6 rounded-full flex items-center justify-center text-off-white font-semibold text-xs bg-parletto-plum overflow-hidden">
              {user?.photo_url ? (
                <img src={user.photo_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <span aria-hidden="true">{user?.name?.charAt(0).toUpperCase() || "U"}</span>
              )}
            </span>
            {/* Active is a green dot, away a hollow one, as in Slack */}
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white ${
                away ? "bg-white border-2 border-gray-400" : "bg-green-500"
              }`}
              data-you-presence={away ? "away" : "active"}
            >
              <span className="sr-only">{away ? ", away" : ", active"}</span>
            </span>
          </span>
          You
        </button>
      </div>
    </nav>
  );
};
