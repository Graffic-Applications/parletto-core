import React from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useChannels, useDirectMessages } from "../../lib/hooks/useChannels";
import { useNotifications } from "../../contexts/NotificationsContext";
import { Channel } from "../../types";
import { LoadingSpinner } from "../ui";

const ChannelItem: React.FC<{
  channel: Channel;
  isActive: boolean;
  unreadCount: number;
  organizationId: string;
  icon?: React.ReactNode;
}> = ({ channel, isActive, unreadCount, organizationId, icon }) => {
  return (
    <Link
      to={`/organizations/${organizationId}/channels/${channel.id}`}
      className={`flex items-center px-4 py-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition-colors relative ${
        isActive ? "bg-teal-50 text-teal-700 border-r-2 border-teal-500" : ""
      }`}
    >
      {icon}
      <span
        className={`flex-1 text-sm font-medium ${
          isActive ? "font-semibold" : ""
        }`}
      >
        {channel.name}
      </span>
      {unreadCount > 0 ? (
        <span
          className="bg-teal-500 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center ml-2"
          style={{ backgroundColor: "#14b8a6", color: "white" }}
        >
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : (
        <span
          className="bg-teal-500 text-white text-xs w-5 h-5 rounded-full flex items-center justify-center ml-2 hidden"
          style={{ backgroundColor: "#14b8a6", color: "white" }}
        >
          0
        </span>
      )}
    </Link>
  );
};

export const ChannelsSidebar: React.FC = () => {
  const location = useLocation();
  const { organizationId } = useParams<{ organizationId: string }>();
  const { data: channels = [], isLoading: channelsLoading } = useChannels();
  const { data: directMessages = [], isLoading: dmsLoading } =
    useDirectMessages();
  const { unreadCounts } = useNotifications();

  // Match both legacy and new URL patterns
  const currentChannelId =
    location.pathname.match(/\/channels\/(\d+)/)?.[1] ||
    location.pathname.match(/\/organizations\/\d+\/channels\/(\d+)/)?.[2];

  return (
    <aside className="w-64 bg-white text-gray-700 flex flex-col shrink-0 border-r border-gray-200">
      <div className="flex-1 overflow-y-auto py-4">
        {/* Activity section */}
        <div className="mb-4">
          <div className="px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Activity
          </div>
          <Link
            to={
              organizationId
                ? `/organizations/${organizationId}/mentions`
                : "/mentions"
            }
            className={`flex items-center px-4 py-2 text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition-colors relative ${
              location.pathname.includes("/mentions")
                ? "bg-teal-50 text-teal-700 border-r-2 border-teal-500"
                : ""
            }`}
          >
            <span
              className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                location.pathname === "/mentions"
                  ? "text-teal-700 font-semibold"
                  : "text-gray-400"
              }`}
            >
              @
            </span>
            <span
              className={`flex-1 text-sm font-medium ${
                location.pathname === "/mentions" ? "font-semibold" : ""
              }`}
            >
              Your Mentions
            </span>
          </Link>
        </div>

        {/* Channels section */}
        <div className="mb-4">
          <div className="flex items-center justify-between px-4 py-2">
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Channels
            </div>
            <Link
              to={
                organizationId
                  ? `/organizations/${organizationId}/channels/new`
                  : "/channels/new"
              }
              className="text-gray-400 hover:text-teal-600 hover:bg-gray-50 rounded transition-colors cursor-pointer px-2"
              title="Search or create channel"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </Link>
          </div>
          {channelsLoading ? (
            <div className="px-4 py-2">
              <LoadingSpinner text="Loading..." size="sm" />
            </div>
          ) : channels.length > 0 ? (
            channels.map((channel) => {
              const isActive = currentChannelId === String(channel.id);
              const unreadCount = unreadCounts[channel.id] || 0;
              const icon =
                channel.kind === "private_channel" ? (
                  <span
                    className={`mr-2 w-4 h-4 leading-none flex items-center justify-center ${
                      isActive ? "text-teal-700" : "text-gray-400"
                    }`}
                    style={{ verticalAlign: "baseline" }}
                  >
                    🔒
                  </span>
                ) : (
                  <span
                    className={`font-bold mr-2 text-sm w-4 h-4 flex items-center justify-center ${
                      isActive ? "text-teal-700 font-semibold" : "text-gray-400"
                    }`}
                  >
                    #
                  </span>
                );

              return (
                <ChannelItem
                  key={channel.id}
                  channel={channel}
                  isActive={isActive}
                  unreadCount={unreadCount}
                  organizationId={organizationId || ""}
                  icon={icon}
                />
              );
            })
          ) : (
            <div className="px-4 py-2 text-center text-gray-500">
              <p className="text-sm mb-2">No channels yet</p>
              <Link
                to={
                  organizationId
                    ? `/organizations/${organizationId}/channels/new`
                    : "/channels/new"
                }
                className="text-teal-600 hover:text-teal-700 text-sm font-medium underline"
              >
                Create one
              </Link>
            </div>
          )}
        </div>

        {/* Direct messages section */}
        <div>
          <div className="flex items-center justify-between px-4 py-2">
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
              Direct messages
            </div>
            <Link
              to={
                organizationId
                  ? `/organizations/${organizationId}/dms/new`
                  : "/dms/new"
              }
              className="text-gray-400 hover:text-teal-600 px-2 py-1 rounded cursor-pointer"
              title="New direct message"
            >
              +
            </Link>
          </div>
          {dmsLoading ? (
            <div className="px-4 py-2 text-gray-500 text-sm">Loading...</div>
          ) : directMessages.length > 0 ? (
            directMessages.map((channel) => {
              const isActive = currentChannelId === String(channel.id);
              const unreadCount = unreadCounts[channel.id] || 0;

              return (
                <ChannelItem
                  key={channel.id}
                  channel={channel}
                  isActive={isActive}
                  unreadCount={unreadCount}
                  organizationId={organizationId || ""}
                  icon={
                    <span
                      className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                        isActive
                          ? "text-teal-700 font-semibold"
                          : "text-gray-400"
                      }`}
                    >
                      @
                    </span>
                  }
                />
              );
            })
          ) : (
            <div className="px-4 py-2 text-gray-400 text-sm">No recent DMs</div>
          )}
        </div>
      </div>
    </aside>
  );
};
