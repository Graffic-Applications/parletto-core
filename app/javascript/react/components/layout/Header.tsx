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
} from "lucide-react";
import { Channel } from "../../types";
import { Dropdown } from "../dialogs/Dropdown";
import BackButton from "../ui/BackButton";
import ChannelName from "../ui/ChannelName";

interface HeaderProps {
  channel: Channel;
  onToggleMute?: () => void;
  onLeave?: () => void;
  onDelete?: () => void;
  isMuted?: boolean;
  canDelete?: boolean;
  onBack?: () => void;
}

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
  onToggleMute,
  onLeave,
  onDelete,
  isMuted = false,
  canDelete = false,
  onBack,
}) => {
  const isDM = channel.kind === "direct_message";
  const isPrivate = channel.kind === "private_channel";

  return (
    <div className="bg-white text-gray-900 px-4 py-3 md:p-4 flex justify-between items-center border-b border-gray-200 shrink-0">
      <div className="flex items-center gap-2">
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
      </div>
      <div className="flex items-center gap-2">
        <Dropdown
          align="right"
          button={
            <button
              type="button"
              className="inline-flex items-center justify-center rounded p-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors"
              aria-label="Channel actions"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          }
        >
          {/* Toggle mute action */}
          {onToggleMute && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onToggleMute();
              }}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              {isMuted ? (
                <>
                  <BellOff className="w-4 h-4" />
                  Unmute channel
                </>
              ) : (
                <>
                  <Bell className="w-4 h-4" />
                  Mute channel
                </>
              )}
            </button>
          )}

          {/* Leave channel action - only for non-DM channels */}
          {!isDM && onLeave && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onLeave();
              }}
              className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Leave channel
            </button>
          )}

          {/* Delete channel action - only when user has permission */}
          {canDelete && onDelete && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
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
