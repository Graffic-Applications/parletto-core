import React from "react";
import { X, MessageSquareMore, ArrowLeft, Search } from "lucide-react";
import { Message } from "../../../types";
import { useThreadFollow } from "../../../lib/hooks/useThreadFollow";

// Follow/Following: follows the thread without replying, or unfollows it,
// as the message menus' Follow thread (PCORE-858)
const ThreadFollowButton: React.FC<{
  root: Message;
  currentUserId?: number;
}> = ({ root, currentUserId }) => {
  const { following, toggleFollow } = useThreadFollow(root, currentUserId);
  return (
    <button
      type="button"
      onClick={() => void toggleFollow()}
      aria-pressed={following}
      title={following ? "Unfollow thread" : "Follow thread"}
      data-thread-follow
      className={`shrink-0 rounded px-2 py-1 md:py-0.5 text-xs font-medium border cursor-pointer transition-colors min-h-8 md:min-h-0 ${
        following
          ? "border-gray-200 text-gray-600 hover:border-gray-300 hover:text-gray-800"
          : "border-parletto-plum text-parletto-plum hover:bg-parletto-plum/5"
      }`}
    >
      {following ? "Following" : "Follow"}
    </button>
  );
};

interface ThreadPanelHeaderProps {
  onClose: () => void;
  onBack: () => void;
  isMobile: boolean;
  // Phones only: the conversation on a second line under "Thread"
  // ("#general", or the DM person's name), which goes to it when tapped
  channelLabel?: string;
  onOpenChannel?: () => void;
  // Phones only: opens the full-screen search
  onSearch?: () => void;
  // The thread's root, for Follow/Following; none for a deleted root
  root?: Message;
  currentUserId?: number;
}

export const ThreadPanelHeader: React.FC<ThreadPanelHeaderProps> = ({
  onClose,
  onBack,
  isMobile,
  channelLabel,
  onOpenChannel,
  onSearch,
  root,
  currentUserId,
}) => {
  const showChannel = isMobile && !!channelLabel;
  return (
    <div className="px-3 py-1.5 md:p-3 border-b border-gray-200 flex items-center justify-between shrink-0">
      <div className="flex items-center gap-2 min-w-0">
        {/* Back arrow - mobile only */}
        {isMobile && (
          <button
            onClick={onBack}
            data-phone-back
            className="inline-flex md:hidden items-center justify-center rounded p-3 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors -ml-2.5 -mr-0.5"
            aria-label="Back"
            type="button"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        {showChannel ? (
          // The button's tap area covers both lines, 44px tall
          <div className="relative flex flex-col justify-center min-w-0 min-h-11">
            <div className="flex items-center gap-2 text-parletto-plum font-semibold text-sm">
              <MessageSquareMore className="w-4 h-4 shrink-0" />
              <span>Thread</span>
            </div>
            <button
              type="button"
              onClick={onOpenChannel}
              data-thread-channel
              aria-label={`Go to ${channelLabel}`}
              className="self-start max-w-full truncate text-left text-xs text-gray-500 hover:text-parletto-plum cursor-pointer after:absolute after:inset-0"
            >
              {channelLabel}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-parletto-plum font-semibold text-sm">
            <MessageSquareMore className="w-4 h-4" />
            <span>Thread</span>
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {root && currentUserId !== undefined && (
          <ThreadFollowButton root={root} currentUserId={currentUserId} />
        )}
        {/* Search - mobile only */}
        {isMobile && onSearch && (
          <button
            onClick={onSearch}
            className="inline-flex md:hidden items-center justify-center rounded p-3 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer transition-colors -mr-2.5"
            title="Search"
            aria-label="Search"
            type="button"
          >
            <Search className="w-5 h-5" />
          </button>
        )}
        {/* Close button - desktop only */}
        {!isMobile && (
          <button
            className="hidden md:inline-flex text-gray-500 hover:text-gray-700 cursor-pointer"
            onClick={onClose}
            type="button"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        )}
      </div>
    </div>
  );
};
