import React from "react";
import { Link } from "react-router-dom";
import { AtSign } from "lucide-react";
import { Channel } from "../../types";
import { usePresence } from "../../contexts/PresenceContext";
import { OnlineDot } from "../ui/OnlineDot";
import { StatusEmoji } from "../ui/StatusEmoji";
import { formatRelativeTime } from "../../lib/utils/dateFormatting";

interface DirectMessageRowProps {
  channel: Channel;
  organizationId: number | string;
  unreadCount: number;
}

/**
 * One conversation on the phone's DMs tab (PCORE-878): who it is with,
 * online and status, when it last had a message and its unread badge.
 */
export const DirectMessageRow: React.FC<DirectMessageRowProps> = ({
  channel,
  organizationId,
  unreadCount,
}) => {
  const { isOnline, statusFor } = usePresence();
  // Only a one-to-one DM has a single person to show as online
  const otherUserId =
    channel.dm_user_ids?.length === 1 ? channel.dm_user_ids[0] : null;
  const unread = unreadCount > 0;

  return (
    <Link
      to={`/organizations/${organizationId}/channels/${channel.id}`}
      data-dm-row={channel.id}
      className="flex items-center gap-3 px-4 py-3 min-h-14 border-b border-gray-100 hover:bg-gray-50 transition-colors"
    >
      <span
        className={`relative w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center shrink-0 ${
          channel.muted ? "text-gray-300" : "text-gray-500"
        }`}
      >
        <AtSign className="w-5 h-5" aria-hidden="true" />
        {otherUserId !== null && isOnline(otherUserId) && (
          <OnlineDot className="absolute -bottom-0.5 -right-0.5" />
        )}
      </span>
      <span className="flex-1 min-w-0 flex items-center">
        <span
          className={`min-w-0 truncate ${
            unread
              ? "font-bold text-gray-900"
              : channel.muted
                ? "text-gray-500"
                : "text-gray-700"
          }`}
          data-dm-unread={unread || undefined}
        >
          {channel.name}
        </span>
        {channel.muted && <span className="sr-only">, muted</span>}
        {otherUserId !== null && (
          <StatusEmoji status={statusFor(otherUserId)} className="ml-1.5" />
        )}
      </span>
      {channel.last_message_at && (
        <span className="text-xs text-gray-500 shrink-0">
          {formatRelativeTime(channel.last_message_at)}
        </span>
      )}
      {unread && (
        <span className="bg-parletto-plum text-off-white text-xs min-w-5 h-5 px-1 rounded-full flex items-center justify-center shrink-0">
          {unreadCount > 99 ? "99+" : unreadCount}
          <span className="sr-only">
            {unreadCount === 1 ? " unread message" : " unread messages"}
          </span>
        </span>
      )}
    </Link>
  );
};
