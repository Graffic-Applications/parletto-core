import React, { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AtSign, CheckCheck, Hash, Inbox, Layers, Lock, Star } from "lucide-react";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useNotifications } from "../../contexts/NotificationsContext";
import { unreadsService, UnreadGroup } from "../../lib/services/unreads";
import { messagePath } from "../../lib/utils/messageLinks";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";
import { LoadingSpinner } from "../ui";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";

export const UNREADS_EMPTY = "No unread messages in any channel or DM.";

const groupLabel = (group: UnreadGroup) =>
  group.kind === "direct_message" ? group.name : `#${group.name}`;

const GroupIcon: React.FC<{ group: UnreadGroup }> = ({ group }) => {
  const Icon =
    group.kind === "direct_message"
      ? AtSign
      : group.kind === "private_channel"
        ? Lock
        : Hash;
  return <Icon className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />;
};

/**
 * All unreads: every channel and DM with unread messages, starred
 * first, then the newest message first, each with its unread messages after
 * the read point (up to 20), thread replies on the badge too. Each message opens with its message link; "Mark
 * as read" is the sidebar row's mark_as_read. The list is fetched again
 * whenever the organization's unread count changes, so new messages and
 * reads elsewhere show up.
 */
export const UnreadsPage: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const queryKey = ["unreads", organizationId];
  const {
    organizationCounts,
    markAsRead,
    releaseUnreadHold,
    applyUnreadCounts,
  } = useNotifications();
  const unreadTotal = organizationId
    ? (organizationCounts[organizationId] ?? 0)
    : 0;

  // Skips the first run: the query has just fetched
  const seenTotal = useRef(unreadTotal);

  // The badges come with the list and are set from it, so the sidebar
  // never shows a number over an empty page: a read on another device
  // that this one missed had left it there (PCORE-605). Set as fetched,
  // not from the cache, and not counted as a change to fetch again for.
  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey,
    queryFn: async () => {
      const response = await unreadsService.list();
      if (response.unread_counts) {
        seenTotal.current = organizationId
          ? (response.unread_counts.organization_counts?.[organizationId] ??
            0)
          : 0;
        applyUnreadCounts(response.unread_counts);
      }
      return response;
    },
    enabled: !!organizationId,
  });

  useEffect(() => {
    if (seenTotal.current === unreadTotal) return;
    seenTotal.current = unreadTotal;
    refetch();
  }, [unreadTotal, refetch]);

  const markGroupRead = (group: UnreadGroup) => {
    releaseUnreadHold(group.id);
    markAsRead(group.id);
    queryClient.setQueryData<{ groups: UnreadGroup[] }>(queryKey, (current) =>
      current
        ? { groups: current.groups.filter(({ id }) => id !== group.id) }
        : current
    );
  };

  const groups = data?.groups ?? [];
  // An empty list cached from an earlier visit is not shown under a badge
  // while the page fetches again
  const loading =
    isLoading || (isFetching && groups.length === 0 && unreadTotal > 0);
  const base = `/organizations/${organizationId}`;

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-6 border-b border-gray-200 bg-white">
        <div className="flex flex-row items-center gap-2">
          <BackButton onBack={() => navigate(organizationId ? base : "/")} />
          <ChannelName icon={<Inbox className="w-4 h-4" />} text="Unreads" />
          {groups.length > 0 && (
            <Link
              to={`${base}/catch-up`}
              className="ml-auto inline-flex items-center gap-1 min-h-11 md:min-h-0 rounded px-2 py-1.5 text-sm font-medium text-parletto-plum hover:bg-gray-100 shrink-0"
            >
              <Layers className="w-4 h-4" aria-hidden="true" />
              Catch up
            </Link>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-gray-50">
        {loading ? (
          <LoadingSpinner text="Loading..." fullScreen />
        ) : isError ? (
          <p className="p-8 text-center text-gray-600">
            Unread messages could not be loaded.
          </p>
        ) : groups.length > 0 ? (
          groups.map((group) => (
            <section
              key={group.id}
              aria-labelledby={`unreads-group-${group.id}`}
              data-unreads-group={group.id}
              className="border-b border-gray-200"
            >
              <div className="flex items-center gap-2 px-4 pt-4 pb-2">
                <GroupIcon group={group} />
                <h3
                  id={`unreads-group-${group.id}`}
                  className="flex-1 min-w-0 truncate text-sm font-semibold text-gray-900"
                >
                  <Link
                    to={`${base}/channels/${group.id}`}
                    className="hover:text-parletto-plum"
                  >
                    {groupLabel(group)}
                  </Link>
                </h3>
                {group.starred && (
                  <Star
                    className="w-3.5 h-3.5 text-gray-400 shrink-0"
                    aria-label="Starred"
                  />
                )}
                <button
                  type="button"
                  onClick={() => markGroupRead(group)}
                  className="inline-flex items-center gap-1 min-h-11 md:min-h-0 rounded px-2 py-1.5 text-sm text-gray-500 hover:text-parletto-plum hover:bg-gray-100 cursor-pointer shrink-0"
                  aria-label={`Mark ${groupLabel(group)} as read`}
                >
                  <CheckCheck className="w-4 h-4" aria-hidden="true" />
                  Mark as read
                </button>
              </div>
              <ul aria-label={`Unread in ${groupLabel(group)}`}>
                {group.messages.map((message) => (
                  <li key={message.id}>
                    <Link
                      to={messagePath(
                        organizationId as number,
                        group.id,
                        message.id,
                        message.thread_root_id
                      )}
                      className="block px-4 py-2 hover:bg-gray-100 transition-colors"
                    >
                      <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                        <strong className="text-gray-900 text-sm font-semibold">
                          {message.user.name}
                        </strong>
                        <span className="text-gray-500 text-xs">
                          {formatRelativeTime(message.created_at)}
                        </span>
                        {message.in_thread_only && (
                          <span className="text-gray-500 text-xs">
                            Replied in a thread
                          </span>
                        )}
                      </div>
                      <div className="text-gray-800 text-sm line-clamp-3 break-words">
                        {message.excerpt || "(attachment)"}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
              {/* The badge counts only what can't be listed, e.g. a
                  deleted message */}
              {group.messages.length === 0 && (
                <Link
                  to={`${base}/channels/${group.id}`}
                  className="block px-4 pb-3 pt-1 text-sm font-medium text-parletto-plum hover:underline"
                >
                  Open {groupLabel(group)}
                </Link>
              )}
              {group.more_count > 0 && (
                <Link
                  to={`${base}/channels/${group.id}`}
                  className="block px-4 pb-3 pt-1 text-sm font-medium text-parletto-plum hover:underline"
                >
                  Open {groupLabel(group)} for {group.more_count} more
                </Link>
              )}
            </section>
          ))
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-lg">
              <Inbox className="w-12 h-12 mx-auto mb-4 text-gray-300" />
              <p className="text-gray-600">{UNREADS_EMPTY}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
