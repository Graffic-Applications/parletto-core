import React from "react";
import {
  MoreVertical,
  Bell,
  BellOff,
  LogOut,
  Trash2,
  Lock,
  Hash,
  AtSign,
  Users,
  UserPlus,
  Pencil,
  Pin,
  Search,
  Star,
  Check,
  Bookmark,
  Megaphone,
} from "lucide-react";
import { Channel, NotificationLevel } from "../../types";
import { Dropdown } from "../dialogs/Dropdown";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";

interface HeaderProps {
  channel: Channel;
  // Sets the current user's notification level for it
  onSetNotificationLevel?: (level: NotificationLevel) => void;
  onLeave?: () => void;
  onDelete?: () => void;
  onShowMembers?: () => void;
  onAddPeople?: () => void;
  onRename?: () => void;
  // Opens the topic dialog; without it the topic is shown read-only
  onEditTopic?: () => void;
  // Opens the Pinned messages list; pinnedCount is shown on the button
  onShowPinned?: () => void;
  pinnedCount?: number;
  // Opens the Add bookmark dialog; left out for archived channels
  onAddBookmark?: () => void;
  // Turns "Only owners can post" on or off; organization owners
  // only, never in a DM
  onToggleOnlyOwnersCanPost?: () => void;
  // Opens the sidebar message search with in:<channel> filled in
  onSearchInChannel?: () => void;
  // Phones only: a Search button that opens the full-screen search
  onSearch?: () => void;
  notificationLevel?: NotificationLevel;
  // Stars or unstars it for the current user; isStarred fills the star
  onToggleStar?: () => void;
  isStarred?: boolean;
  canDelete?: boolean;
  onBack?: () => void;
}

const NOTIFICATION_LEVEL_OPTIONS: Array<{
  level: NotificationLevel;
  label: string;
  icon: React.ReactNode;
}> = [
  { level: "all", label: "All messages", icon: <Bell className="w-4 h-4" /> },
  {
    level: "mentions",
    label: "Only mentions",
    icon: <AtSign className="w-4 h-4" />,
  },
  { level: "muted", label: "Muted", icon: <BellOff className="w-4 h-4" /> },
];

const formatDMRecipients = (
  members: Array<{ id: number; name: string }>
): string => {
  if (members.length === 0) {
    return "Direct message";
  }

  if (members.length === 1) {
    return `DM with ${members[0].name}`;
  }

  if (members.length === 2) {
    return `DM with ${members[0].name} and ${members[1].name}`;
  }

  // More than 2 people
  const allButLast = members
    .slice(0, -1)
    .map((m) => m.name)
    .join(", ");
  const last = members[members.length - 1].name;
  return `DM with ${allButLast}, and ${last}`;
};

export const Header: React.FC<HeaderProps> = ({
  channel,
  onSetNotificationLevel,
  onLeave,
  onDelete,
  onShowMembers,
  onAddPeople,
  onRename,
  onEditTopic,
  onShowPinned,
  pinnedCount = 0,
  onAddBookmark,
  onToggleOnlyOwnersCanPost,
  onSearchInChannel,
  onSearch,
  notificationLevel = "all",
  onToggleStar,
  isStarred = false,
  canDelete = false,
  onBack,
}) => {
  const isDM = channel.kind === "direct_message";
  const isPrivate = channel.kind === "private_channel";
  const topic = channel.description ?? "";
  const starLabel = `${isStarred ? "Unstar" : "Star"} ${
    isDM ? "direct message" : "channel"
  }`;

  return (
    <div className="bg-white text-gray-900 px-4 py-1.5 md:p-4 flex justify-between items-center gap-2 border-b border-gray-200 shrink-0">
      {/* min-w-0 lets a long name truncate, so the controls on the right stay
          in view when the column is narrow (e.g. next to the thread panel) */}
      <div className="flex items-center gap-2 min-w-0">
        {/* Back button - only show on mobile when onBack is provided */}
        {onBack && <BackButton onBack={onBack} />}
        {isDM ? (
          <ChannelName
            icon={<AtSign className="w-4 h-4" />}
            text={
              channel.members
                ? formatDMRecipients(channel.members)
                : "Direct message"
            }
          />
        ) : (
          <ChannelName
            icon={
              isPrivate ? (
                <Lock className="w-4 h-4" />
              ) : (
                <Hash className="w-4 h-4" />
              )
            }
            text={channel.name}
          />
        )}
        {/* The topic, on one line next to the name; the title holds the full
            text when it is cut off. DMs have no topic. It gives up its width
            before the name does (shrink-[100]): on a phone an even share cut
            "mobile-team" to "mobil…" next to "Set a…". */}
        {!isDM &&
          (onEditTopic ? (
            <button
              type="button"
              onClick={onEditTopic}
              title={topic || undefined}
              aria-label={topic ? `Topic: ${topic}. Edit topic` : undefined}
              data-testid="channel-topic"
              className={`min-w-0 shrink-[100] truncate text-left text-sm rounded px-1 py-0.5 hover:bg-gray-50 cursor-pointer transition-colors ${
                topic
                  ? "text-gray-500 hover:text-gray-700"
                  : "text-gray-400 hover:text-parletto-plum"
              }`}
            >
              {topic || "Set a topic"}
            </button>
          ) : (
            topic && (
              <span
                title={topic}
                data-testid="channel-topic"
                className="min-w-0 shrink-[100] truncate text-sm text-gray-500 px-1"
              >
                {topic}
              </span>
            )
          ))}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {/* On a phone the sidebar's search box is a screen away */}
        {onSearch && (
          <button
            type="button"
            onClick={onSearch}
            className="md:hidden inline-flex items-center justify-center rounded px-2 py-1.5 min-h-11 min-w-11 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors"
            title="Search"
            aria-label="Search"
          >
            <Search className="w-4 h-4" />
          </button>
        )}
        {onToggleStar && (
          <button
            type="button"
            onClick={onToggleStar}
            aria-pressed={isStarred}
            className={`inline-flex items-center justify-center rounded px-2 py-1.5 min-h-11 min-w-11 md:min-h-0 md:min-w-0 hover:bg-gray-50 cursor-pointer transition-colors ${
              isStarred
                ? "text-parletto-plum"
                : "text-gray-500 hover:text-parletto-plum"
            }`}
            title={starLabel}
            aria-label={starLabel}
            data-testid="channel-star"
          >
            <Star className={`w-4 h-4 ${isStarred ? "fill-current" : ""}`} />
          </button>
        )}
        {onShowPinned && (
          <button
            type="button"
            onClick={onShowPinned}
            className="inline-flex items-center justify-center gap-1 rounded px-2 py-1.5 min-h-11 min-w-11 md:min-h-0 md:min-w-0 text-sm text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors"
            title="Pinned messages"
            aria-label={`Pinned messages (${pinnedCount})`}
          >
            <Pin className="w-4 h-4" />
            <span className="hidden sm:inline">Pinned</span>
            {/* No count without pins: on a phone the label is hidden, so a 0
                would sit next to the pin like an unread badge */}
            {pinnedCount > 0 && (
              <span data-testid="pinned-count">{pinnedCount}</span>
            )}
          </button>
        )}
        <Dropdown
          align="right"
          button={
            <button
              type="button"
              className="inline-flex items-center justify-center rounded p-3 md:p-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors"
              aria-label="Channel actions"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          }
        >
          {/* Members list - for every channel, DMs included */}
          {onShowMembers && (
            <button
              onClick={onShowMembers}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              <Users className="w-4 h-4" />
              Members
            </button>
          )}

          {/* Search in channel - never for DMs, which in: can't name */}
          {!isDM && onSearchInChannel && (
            <button
              onClick={onSearchInChannel}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              <Search className="w-4 h-4" />
              Search in this channel
            </button>
          )}

          {/* Add a link to the bookmarks bar under the header */}
          {onAddBookmark && (
            <button
              onClick={onAddBookmark}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              <Bookmark className="w-4 h-4" />
              Add bookmark
            </button>
          )}

          {/* Add people action - never for DMs, which can't gain members */}
          {!isDM && onAddPeople && (
            <button
              onClick={onAddPeople}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              <UserPlus className="w-4 h-4" />
              Add people
            </button>
          )}

          {/* Rename action - never for DMs, which have no name of their own */}
          {!isDM && onRename && (
            <button
              onClick={onRename}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              <Pencil className="w-4 h-4" />
              Rename channel
            </button>
          )}

          {/* Announcement channel: a checkbox, as it stays a
              setting of the channel */}
          {!isDM && onToggleOnlyOwnersCanPost && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={!!channel.only_owners_can_post}
              onClick={onToggleOnlyOwnersCanPost}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              <Megaphone className="w-4 h-4" />
              <span className="flex-1">Only owners can post</span>
              {channel.only_owners_can_post && (
                <Check className="w-4 h-4 text-parletto-plum" />
              )}
            </button>
          )}

          {/* Notification level: all messages, only mentions
              or muted */}
          {onSetNotificationLevel && (
            <div
              role="group"
              aria-label="Notifications"
              className="border-y border-gray-100 py-1 my-1"
            >
              <div className="px-4 py-1 text-xs font-medium text-gray-500">
                Notifications
              </div>
              {NOTIFICATION_LEVEL_OPTIONS.map(({ level, label, icon }) => {
                const selected = notificationLevel === level;
                return (
                  <button
                    key={level}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      if (!selected) onSetNotificationLevel(level);
                    }}
                    className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
                  >
                    {icon}
                    <span className="flex-1">{label}</span>
                    {selected && (
                      <Check className="w-4 h-4 text-parletto-plum" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Leave channel action - only for non-DM channels */}
          {!isDM && onLeave && (
            <button
              onClick={onLeave}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Leave channel
            </button>
          )}

          {/* Delete channel action - only when user has permission */}
          {canDelete && onDelete && (
            <button
              onClick={onDelete}
              className="w-full text-left px-4 py-2 text-sm text-error hover:bg-error/10 transition-colors flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              Delete channel
            </button>
          )}
        </Dropdown>
      </div>
    </div>
  );
};
