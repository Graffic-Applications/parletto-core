import React, { useRef, useEffect, useState } from "react";
import { Message } from "../../types";
import { messagesService } from "../../lib/services/messages";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import {
  SmilePlus,
  MessageSquareReply,
  BellOff,
  Bell,
  Pencil,
  Trash2,
  Clock,
  Link,
  Pin,
  PinOff,
  Bookmark,
  BookmarkMinus,
  AlarmClock,
  MailOpen,
  Forward,
} from "lucide-react";
import { DeleteMessageDialog } from "../dialogs/DeleteMessageDialog";
import { EditHistoryDialog } from "../dialogs/EditHistoryDialog";
import { ForwardMessageDialog } from "../dialogs/ForwardMessageDialog";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import {
  pickedEmoji,
  useCustomEmojiPicker,
} from "../../lib/hooks/useCustomEmojiPicker";
import { useResolvedTheme } from "../../lib/hooks/useResolvedTheme";
import { useCopyMessageLink } from "../../lib/hooks/useCopyMessageLink";
import { useChannelPins } from "../../contexts/ChannelPinsContext";
import { useSavedMessages } from "../../contexts/SavedMessagesContext";
import { useMessageReminders } from "../../contexts/MessageRemindersContext";
import { REMINDER_PRESETS } from "../../lib/utils/reminderPresets";

interface MessageContextMenuProps {
  message: Message;
  currentUserId?: number;
  inThreadPanel?: boolean;
  threadParticipationMuted?: boolean;
  onReactionUpdate?: () => void;
  onEdit?: (messageId: number) => void;
  onDelete?: (messageId: number) => Promise<void>;
  onViewThread?: (messageId: number) => Promise<void>;
  onThreadMuteChange?: (muted: boolean) => Promise<void>;
  onMarkUnread?: (messageId: number) => void;
}

const QUICK_REACTIONS = ["👍", "❤️", "😂"];

export const MessageContextMenu: React.FC<MessageContextMenuProps> = ({
  message,
  currentUserId,
  inThreadPanel = false,
  threadParticipationMuted,
  onReactionUpdate,
  onEdit,
  onDelete,
  onViewThread,
  onThreadMuteChange,
  onMarkUnread,
}) => {
  const emojiTheme = useResolvedTheme() === "dark" ? Theme.DARK : Theme.LIGHT;
  // The organization's own emoji, in a "Custom" group (PCORE-239)
  const customEmojiPicker = useCustomEmojiPicker();
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const pickerContainerRef = useRef<HTMLDivElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(threadParticipationMuted ?? true);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showEditHistoryDialog, setShowEditHistoryDialog] = useState(false);
  const [showForwardDialog, setShowForwardDialog] = useState(false);
  const reminderMenuRef = useRef<HTMLDivElement>(null);
  const [reminderMenuOpen, setReminderMenuOpen] = useState(false);

  const isOwnMessage = currentUserId === message.user_id;
  // Poll messages can't be edited (the text mirrors the question)
  const canEdit = isOwnMessage && !message.poll;
  const isRootMessage = message.thread_root_id === null;
  const copyLink = useCopyMessageLink(message);
  const channelPins = useChannelPins();
  const isPinned = channelPins?.isPinned(message.id) ?? false;
  const savedMessages = useSavedMessages();
  const isSaved = savedMessages?.isSaved(message.id) ?? false;
  const messageReminders = useMessageReminders();

  // Check if user has reacted with a specific emoji
  const userHasReacted = (emoji: string): boolean => {
    if (!currentUserId || !message.reactions) return false;
    const reaction = message.reactions.find((r) => r.emoji === emoji);
    return reaction?.users.some((u) => u.id === currentUserId) ?? false;
  };

  // Toggle reaction
  const handleToggleReaction = async (emoji: string) => {
    if (!currentUserId) return;

    try {
      const hasReacted = userHasReacted(emoji);
      if (hasReacted) {
        await messagesService.removeReaction(
          message.channel_id,
          message.id,
          emoji
        );
      } else {
        await messagesService.addReaction(
          message.channel_id,
          message.id,
          emoji
        );
      }
      onReactionUpdate?.();
    } catch (error) {
      if (!reportChannelNotFound(error, message.channel_id)) {
        console.error("Failed to toggle reaction:", error);
      }
    }
  };

  // Toggle thread mute
  const handleToggleThreadMute = async () => {
    if (!isRootMessage || inThreadPanel) return;

    // Optimistically update the state immediately
    const newMutedState = !isMuted;
    setIsMuted(newMutedState);
    onThreadMuteChange?.(newMutedState);

    try {
      const response = await messagesService.toggleThreadMute(
        message.channel_id,
        message.id
      );
      // Sync with server response in case it differs
      setIsMuted(response.muted);
      onThreadMuteChange?.(response.muted);
    } catch (error) {
      if (!reportChannelNotFound(error, message.channel_id)) {
        console.error("Failed to toggle thread mute:", error);
      }
      // Revert on error
      setIsMuted(!newMutedState);
      onThreadMuteChange?.(!newMutedState);
    }
  };

  // Open thread panel
  const handleOpenThread = () => {
    if (inThreadPanel) return;
    onViewThread?.(message.id);
  };

  // Sync isMuted state with prop changes
  useEffect(() => {
    if (threadParticipationMuted !== undefined) {
      setIsMuted(threadParticipationMuted);
    }
  }, [threadParticipationMuted]);

  // Handle emoji picker toggle
  const handleToggleEmojiPicker = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setPickerOpen(!pickerOpen);
  };

  // Handle emoji selection
  const handleEmojiClick = async (emojiData: EmojiClickData) => {
    const emoji = pickedEmoji(emojiData);
    setPickerOpen(false);
    await handleToggleReaction(emoji);
  };

  // Close emoji picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(event.target as Node) &&
        emojiPickerRef.current &&
        !emojiPickerRef.current.contains(event.target as Node)
      ) {
        setPickerOpen(false);
      }
    };

    if (pickerOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
      };
    }
  }, [pickerOpen]);

  // Close the reminder times when clicking outside them or pressing Escape
  useEffect(() => {
    if (!reminderMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (!reminderMenuRef.current?.contains(event.target as Node)) {
        setReminderMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setReminderMenuOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [reminderMenuOpen]);

  // Handle edit history
  const handleEditHistory = () => {
    setShowEditHistoryDialog(true);
  };

  // Handle delete confirmation
  const handleDeleteConfirm = async () => {
    if (!onDelete) return;

    setIsDeleting(true);
    try {
      // Handle both sync and async callbacks
      await onDelete(message.id);
      setShowDeleteDialog(false);
    } catch (error) {
      console.error("Failed to delete message:", error);
      // Keep dialog open on error so user can try again
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <span className="hidden sm:flex ml-[50px] absolute left-full top-1/2 -translate-y-1/2 pointer-events-none opacity-0 group-hover:opacity-100 group-[.picker-open]:opacity-100 transition-opacity duration-150 z-50">
      <span className="flex gap-1 bg-white rounded-md shadow-sm border border-gray-200 p-1 pointer-events-auto">
        {/* Quick reaction buttons */}
        {QUICK_REACTIONS.map((emoji) => {
          const hasReacted = userHasReacted(emoji);
          return (
            <button
              key={emoji}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleToggleReaction(emoji);
              }}
              className={`inline-flex items-center justify-center rounded py-1 px-1.5 text-sm hover:bg-gray-100 cursor-pointer ${
                hasReacted ? "bg-parletto-plum/10" : "text-gray-500"
              }`}
              title={hasReacted ? "Remove reaction" : "Add reaction"}
            >
              {emoji}
            </button>
          );
        })}

        {/* Add reaction button (with emoji picker wrapper) */}
        <div ref={emojiPickerRef} className="inline-flex relative">
          <button
            onClick={handleToggleEmojiPicker}
            className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
            title="Add reaction"
          >
            <SmilePlus className="w-4 h-4" />
          </button>
          {pickerOpen && (
            <div
              ref={pickerContainerRef}
              className="absolute top-full right-0 mt-2 z-[9999] pointer-events-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <EmojiPicker
                theme={emojiTheme}
                onEmojiClick={handleEmojiClick}
                {...customEmojiPicker}
                autoFocusSearch={false}
                skinTonesDisabled
                previewConfig={{ showPreview: false }}
                width={350}
                height={400}
              />
            </div>
          )}
        </div>

        {/* Reply in thread button (only show when not in thread panel) */}
        {!inThreadPanel && (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleOpenThread();
            }}
            className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
            title="Reply in thread"
          >
            <MessageSquareReply className="w-4 h-4" />
          </button>
        )}

        {/* Mute/unmute thread button (only show for root messages, not in thread panel) */}
        {isRootMessage && !inThreadPanel && (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              handleToggleThreadMute();
            }}
            className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
            title={
              isMuted ? "Thread Notifications Off" : "Thread Notifications On"
            }
          >
            {isMuted ? (
              <BellOff className="w-4 h-4" />
            ) : (
              <Bell className="w-4 h-4" />
            )}
          </button>
        )}

        {/* Copy a link to this message */}
        {copyLink && (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              copyLink();
            }}
            className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
            title="Copy link"
            aria-label="Copy link"
          >
            <Link className="w-4 h-4" />
          </button>
        )}

        {/* Forward to another channel or DM (PCORE-222) */}
        {!message.deleted && (
          <>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setShowForwardDialog(true);
              }}
              className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
              title="Forward"
              aria-label="Forward"
            >
              <Forward className="w-4 h-4" />
            </button>
            <ForwardMessageDialog
              isOpen={showForwardDialog}
              onClose={() => setShowForwardDialog(false)}
              message={message}
            />
          </>
        )}

        {/* Pin or unpin, for any member, inside a channel page */}
        {channelPins && !message.deleted && (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              channelPins.togglePin(message);
            }}
            className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
            title={isPinned ? "Unpin message" : "Pin message"}
            aria-label={isPinned ? "Unpin message" : "Pin message"}
          >
            {isPinned ? (
              <PinOff className="w-4 h-4" />
            ) : (
              <Pin className="w-4 h-4" />
            )}
          </button>
        )}

        {/* Save for later or unsave, private to the user (PCORE-206) */}
        {savedMessages && !message.deleted && (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              savedMessages.toggleSave(message);
            }}
            className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
            title={isSaved ? "Unsave message" : "Save message"}
            aria-label={isSaved ? "Unsave message" : "Save message"}
          >
            {isSaved ? (
              <BookmarkMinus className="w-4 h-4" />
            ) : (
              <Bookmark className="w-4 h-4" />
            )}
          </button>
        )}

        {/* Remind me about this later, private to the user (PCORE-217) */}
        {messageReminders && !message.deleted && (
          <div ref={reminderMenuRef} className="inline-flex relative">
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setReminderMenuOpen(!reminderMenuOpen);
              }}
              className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
              title="Remind me"
              aria-label="Remind me"
              aria-haspopup="menu"
              aria-expanded={reminderMenuOpen}
            >
              <AlarmClock className="w-4 h-4" />
            </button>
            {reminderMenuOpen && (
              <div
                role="menu"
                aria-label="Remind me"
                className="absolute top-full right-0 mt-2 z-[9999] w-48 bg-white rounded-md shadow-lg border border-gray-200 py-1 pointer-events-auto"
                onClick={(e) => e.stopPropagation()}
              >
                {REMINDER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    role="menuitem"
                    onClick={(e) => {
                      e.preventDefault();
                      setReminderMenuOpen(false);
                      void messageReminders.remind(message, preset);
                    }}
                    className="block w-full text-left px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-100 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Mark the channel unread from this message on (PCORE-225) */}
        {onMarkUnread && isRootMessage && !inThreadPanel && !message.deleted && (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onMarkUnread(message.id);
            }}
            className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
            title="Mark unread"
            aria-label="Mark unread"
          >
            <MailOpen className="w-4 h-4" />
          </button>
        )}

        {/* Edit message button (only show for message owner) */}
        {canEdit && !message.deleted && (
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onEdit?.(message.id);
            }}
            className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
            title="Edit message"
          >
            <Pencil className="w-4 h-4" />
          </button>
        )}

        {/* Delete message button (only show for message owner, not if already deleted) */}
        {isOwnMessage && !message.deleted && (
          <>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setShowDeleteDialog(true);
              }}
              className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-error hover:bg-error/10 cursor-pointer"
              title="Delete message"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <DeleteMessageDialog
              isOpen={showDeleteDialog}
              onClose={() => setShowDeleteDialog(false)}
              onConfirm={handleDeleteConfirm}
              isDeleting={isDeleting}
            />
          </>
        )}

        {/* View edit history button (show for everyone if message has been edited) */}
        {message.edited && (
          <>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleEditHistory();
              }}
              className="inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer"
              title="View edit history"
            >
              <Clock className="w-4 h-4" />
            </button>
            <EditHistoryDialog
              isOpen={showEditHistoryDialog}
              onClose={() => setShowEditHistoryDialog(false)}
              messageId={message.id}
              channelId={message.channel_id}
            />
          </>
        )}
      </span>
    </span>
  );
};
