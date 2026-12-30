import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { MessageCircle, SquarePen } from "lucide-react";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useNotifications } from "../../contexts/NotificationsContext";
import { useDirectMessages } from "../../lib/hooks/useChannels";
import { useSidebarActivity } from "../../lib/hooks/useSidebarActivity";
import { useDmLastMessages } from "../../lib/hooks/useDmLastMessages";
import { sortSidebarRows } from "../../lib/utils/sidebarFilters";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";
import { PullToRefresh } from "../ui/PullToRefresh";
import { refreshScreen } from "../layout/ForegroundRefresher";
import { DirectMessageRow } from "./DirectMessageRow";

/**
 * The phone's DMs tab (PCORE-878), as Slack's: the sidebar's direct
 * messages, newest activity first, with a line of each one's last message
 * (PCORE-880), their unread badges and a button to start a new one.
 */
export const DirectMessagesPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const { data: directMessages = [], isLoading } = useDirectMessages();
  const { unreadCounts } = useNotifications();
  // A live message moves its conversation to the top
  const activity = useSidebarActivity(directMessages, unreadCounts);
  const rows = sortSidebarRows(directMessages, "recent", activity);
  // Each row's last message, kept in step live (PCORE-880)
  const lastMessages = useDmLastMessages(directMessages, organizationId);

  return (
    <div className="flex-1 flex flex-col overflow-hidden" data-dms-page>
      <div className="px-4 py-1.5 md:p-6 border-b border-gray-200 bg-white" data-page-header>
        <div className="flex flex-row items-center gap-2">
          <BackButton
            onBack={() => navigate(organizationId ? `/organizations/${organizationId}` : "/")}
          />
          <ChannelName icon={<MessageCircle className="w-4 h-4" />} text="Direct messages" />
          <Link
            to={`/organizations/${organizationId}/dms/new`}
            className="ml-auto inline-flex items-center gap-1.5 min-h-11 md:min-h-0 px-3 py-1.5 rounded-lg text-sm font-medium text-parletto-plum hover:bg-parletto-plum/10 transition-colors shrink-0"
          >
            <SquarePen className="w-4 h-4" aria-hidden="true" />
            New message
          </Link>
        </div>
      </div>

      <PullToRefresh
        onRefresh={() => refreshScreen(queryClient, [["directMessages", organizationId]])}
        className="flex-1 overflow-y-auto"
      >
        {isLoading ? (
          <LoadingSpinner text="Loading..." fullScreen />
        ) : rows.length > 0 ? (
          <ul aria-label="Direct messages">
            {rows.map((channel) => (
              <li key={channel.id}>
                <DirectMessageRow
                  channel={channel}
                  organizationId={organizationId ?? ""}
                  unreadCount={unreadCounts[channel.id] || 0}
                  lastMessage={lastMessages[channel.id]}
                />
              </li>
            ))}
          </ul>
        ) : (
          <div className="p-8 text-center text-gray-600">
            <MessageCircle className="w-12 h-12 mx-auto mb-4 text-gray-300" />
            <p>No direct messages yet.</p>
          </div>
        )}
      </PullToRefresh>
    </div>
  );
};
