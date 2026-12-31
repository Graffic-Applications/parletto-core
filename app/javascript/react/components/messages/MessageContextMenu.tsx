import React, { useRef, useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Message } from "../../types";
import { messagesService } from "../../lib/services/messages";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import {
  SmilePlus,
  MessageSquareReply,
  BellOff,
  Bell,
  MessageSquarePlus,
  MessageSquareOff,
  Pencil,
  Trash2,
  Clock,
  Link,
  Copy,
  Pin,
  PinOff,
  Bookmark,
  BookmarkMinus,
  CircleCheck,
  RotateCcw,
  AlarmClock,
  MailOpen,
  Forward,
  MoreHorizontal,
  Flag,
  Ban,
  X,
  Eye,
  EyeOff,
} from "lucide-react";
import type { MediaToggleMenuItem } from "../../lib/utils/collapsibleMedia";
import {
  SidebarRowMenu,
  SidebarRowMenuItem,
} from "../layout/SidebarRowMenu";
import { Tooltip } from "../ui/Tooltip";
import { ReactionEmoji } from "../ui/ReactionEmoji";
import { DeleteMessageDialog } from "../dialogs/DeleteMessageDialog";
import { EditHistoryDialog } from "../dialogs/EditHistoryDialog";
import { ForwardMessageDialog } from "../dialogs/ForwardMessageDialog";
import { ReportDialog } from "../dialogs/ReportDialog";
import EmojiPicker, { EmojiClickData, Theme } from "emoji-picker-react";
import { useSkinTonePicker } from "../../lib/hooks/useSkinTone";
import {
  pickedEmoji,
  useCustomEmojiPicker,
} from "../../lib/hooks/useCustomEmojiPicker";
import { useResolvedTheme } from "../../lib/hooks/useResolvedTheme";
import { useCopyMessageLink } from "../../lib/hooks/useCopyMessageLink";
import { useCopyMessageText } from "../../lib/hooks/useCopyMessageText";
import {
  pinActionLabel,
  useChannelPins,
} from "../../contexts/ChannelPinsContext";
import { useSavedMessages } from "../../contexts/SavedMessagesContext";
import { useMessageReminders } from "../../contexts/MessageRemindersContext";
import { useBlockedUsers } from "../../contexts/BlockedUsersContext";
import { REMINDER_PRESETS } from "../../lib/utils/reminderPresets";
import { useThreadMute } from "../../lib/hooks/useThreadMute";
import { useThreadFollow } from "../../lib/hooks/useThreadFollow";
import { useQuickReactions } from "../../lib/hooks/useQuickReactions";
import { TOOLBAR_QUICK_REACTIONS } from "../../lib/utils/recentEmoji";
import {
  fixedOrigin,
  PickerPlacement,
  pickerPortalTarget,
  placeBesideButton,
} from "../../lib/utils/floatingPicker";
import {
  OPEN_REACTION_PICKER_EVENT,
  REACTION_TRIGGER_ATTR,
  type OpenReactionPickerDetail,
} from "../../lib/utils/reactToLatestMessage";
import {
  MESSAGE_ROW_SELECTOR,
  messageRowActionForKey,
  type MessageRowAction,
} from "../../lib/utils/messageFocus";

const PICKER_SIZE = { width: 350, height: 400, minHeight: 250 };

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
  // Given when the message shows a link preview the user may remove
  onRemoveLinkPreview?: () => void;
  // Given when the message has images, video or a link preview the reader
  // can hide on this device
  mediaToggle?: MediaToggleMenuItem;
  // "corner": over the top right of the message, for one grouped under
  // the message before it, which has no header time to sit beside
  placement?: "after-time" | "corner";
}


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
  onRemoveLinkPreview,
  mediaToggle,
  placement = "after-time",
}) => {
  const emojiTheme = useResolvedTheme() === "dark" ? Theme.DARK : Theme.LIGHT;
  // The organization's own emoji, in a "Custom" group
  const customEmojiPicker = useCustomEmojiPicker();
  // Starts on the user's skin tone; a change is saved for every picker
  const skinTonePicker = useSkinTonePicker();
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const pickerContainerRef = useRef<HTMLDivElement>(null);
  const addReactionRef = useRef<HTMLButtonElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Opened by Cmd/Ctrl+Shift+\ from a composer: focus goes back to it
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [openedByKeyboard, setOpenedByKeyboard] = useState(false);
  const [pickerPlacement, setPickerPlacement] =
    useState<PickerPlacement | null>(null);
  const { isMuted, toggleThreadMute, syncMuted } = useThreadMute(
    message,
    threadParticipationMuted,
    onThreadMuteChange
  );
  const { following, toggleFollow } = useThreadFollow(
    message,
    currentUserId,
    syncMuted
  );
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showEditHistoryDialog, setShowEditHistoryDialog] = useState(false);
  const [showForwardDialog, setShowForwardDialog] = useState(false);
  // The "More actions" menu and the reminder times it leads to, both opened
  // below the More button
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const [moreMenuAt, setMoreMenuAt] = useState<{ x: number; y: number } | null>(
    null
  );
  const [reminderMenuAt, setReminderMenuAt] = useState<{
    x: number;
    y: number;
  } | null>(null);
  // A click on the More button while a menu is open first closes it on
  // mousedown, as a click outside; that click mustn't open it again
  const menuClosedAt = useRef(0);

  const isOwnMessage = currentUserId === message.user_id;
  // Someone else's message can be reported, and its author blocked unless
  // it is a bot's; an app's has no author to report
  const author = !isOwnMessage && !message.app ? message.user : null;
  const blockedUsers = useBlockedUsers();
  const authorBlocked = blockedUsers?.isBlocked(author?.id) ?? false;
  const [showReportDialog, setShowReportDialog] = useState(false);
  // Poll messages can't be edited (the text mirrors the question)
  const canEdit = isOwnMessage && !message.poll;
  const isRootMessage = message.thread_root_id === null;
  const copyLink = useCopyMessageLink(message);
  const copyText = useCopyMessageText(message);
  const channelPins = useChannelPins();
  const isPinned = channelPins?.isPinned(message.id) ?? false;
  const savedMessages = useSavedMessages();
  const isSaved = savedMessages?.isSaved(message.id) ?? false;
  const isCompleted = savedMessages?.isCompleted(message.id) ?? false;
  const messageReminders = useMessageReminders();
  // The user's recent emoji, as on the phone's long-press sheet
  const quickReactions = useQuickReactions(TOOLBAR_QUICK_REACTIONS);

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
    await toggleThreadMute();
  };

  // Open thread panel
  const handleOpenThread = () => {
    if (inThreadPanel) return;
    onViewThread?.(message.id);
  };

  // Handle emoji picker toggle
  const handleToggleEmojiPicker = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    returnFocusRef.current = null;
    setOpenedByKeyboard(false);
    setPickerOpen(!pickerOpen);
  };

  const closePicker = () => {
    setPickerOpen(false);
    const returnTo = returnFocusRef.current;
    returnFocusRef.current = null;
    if (returnTo?.isConnected) returnTo.focus();
  };

  // Handle emoji selection
  const handleEmojiClick = async (emojiData: EmojiClickData) => {
    const emoji = pickedEmoji(emojiData);
    closePicker();
    await handleToggleReaction(emoji);
  };

  // Cmd/Ctrl+Shift+\ in a composer opens the picker on this message
  useEffect(() => {
    const button = addReactionRef.current;
    if (!button) return;
    const open = (event: Event) => {
      const { returnFocusTo } = (event as CustomEvent<OpenReactionPickerDetail>)
        .detail;
      returnFocusRef.current = returnFocusTo;
      setOpenedByKeyboard(true);
      setPickerOpen(true);
    };
    button.addEventListener(OPEN_REACTION_PICKER_EVENT, open);
    return () => button.removeEventListener(OPEN_REACTION_PICKER_EVENT, open);
  }, []);

  // Escape closes the picker only, not a thread around it: on the window,
  // before the document's listeners
  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closePicker();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [pickerOpen]);

  // The picker is portalled over everything, the composer included, and
  // opens above the button when there is no room below it (PCORE-782)
  useLayoutEffect(() => {
    const button = addReactionRef.current;
    if (!pickerOpen || !button) {
      setPickerPlacement(null);
      return;
    }
    const place = () => {
      const placement = placeBesideButton(button, PICKER_SIZE);
      const origin = fixedOrigin(pickerPortalTarget(button));
      setPickerPlacement({
        ...placement,
        left: placement.left - origin.left,
        top: placement.top - origin.top,
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [pickerOpen]);

  // Close emoji picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(event.target as Node) &&
        emojiPickerRef.current &&
        !emojiPickerRef.current.contains(event.target as Node)
      ) {
        // The click puts focus where it lands
        returnFocusRef.current = null;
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

  // Single keys on the keyboard-focused row, as Slack (PCORE-948): the
  // same handlers and checks as the bar and the More menu. Says whether
  // the key did anything.
  const keyboardRowRef = useRef<HTMLElement | null>(null);
  const runRowAction = (action: MessageRowAction, row: HTMLElement): boolean => {
    switch (action) {
      case "edit":
        if (!canEdit || message.deleted || !onEdit) return false;
        onEdit(message.id);
        return true;
      case "react":
        if (!currentUserId || message.deleted) return false;
        // Picking an emoji or Esc puts focus back on the row
        returnFocusRef.current = row;
        setOpenedByKeyboard(true);
        setPickerOpen(true);
        return true;
      case "thread":
        if (inThreadPanel || !onViewThread) return false;
        handleOpenThread();
        return true;
      case "pin":
        if (!channelPins || message.deleted) return false;
        channelPins.togglePin(message);
        return true;
      case "save":
        if (!savedMessages || message.deleted) return false;
        savedMessages.toggleSave(message);
        return true;
      case "unread":
        if (!onMarkUnread || !isRootMessage || inThreadPanel || message.deleted) {
          return false;
        }
        onMarkUnread(message.id);
        return true;
      case "delete":
        if (!isOwnMessage || message.deleted) return false;
        keyboardRowRef.current = row;
        setShowDeleteDialog(true);
        return true;
    }
  };
  const runRowActionRef = useRef(runRowAction);
  runRowActionRef.current = runRowAction;

  useEffect(() => {
    const row = addReactionRef.current?.closest<HTMLElement>(
      MESSAGE_ROW_SELECTOR
    );
    if (!row) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target !== row) return;
      const action = messageRowActionForKey(event);
      if (action && runRowActionRef.current(action, row)) {
        event.preventDefault();
      }
    };
    row.addEventListener("keydown", onKeyDown);
    return () => row.removeEventListener("keydown", onKeyDown);
  }, []);

  // The delete dialog opened from the row gives focus back to it
  const closeDeleteDialog = () => {
    setShowDeleteDialog(false);
    const row = keyboardRowRef.current;
    keyboardRowRef.current = null;
    if (row?.isConnected) requestAnimationFrame(() => row.focus({ preventScroll: true }));
  };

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
      closeDeleteDialog();
    } catch (error) {
      console.error("Failed to delete message:", error);
      // Keep dialog open on error so user can try again
    } finally {
      setIsDeleting(false);
    }
  };

  // Everything but reactions and replies lives behind "More actions", with
  // the same rules as when each had its own button
  const moreItems: SidebarRowMenuItem[] = [];
  if (isRootMessage && !inThreadPanel) {
    moreItems.push({
      label:
        isMuted === undefined
          ? "Thread notifications"
          : isMuted
            ? "Turn on thread notifications"
            : "Turn off thread notifications",
      icon: isMuted === true ? BellOff : Bell,
      onSelect: () => void handleToggleThreadMute(),
    });
    // Follow a thread without replying, or leave one (PCORE-858)
    if (currentUserId !== undefined && !message.deleted) {
      moreItems.push({
        label: following ? "Unfollow thread" : "Follow thread",
        icon: following ? MessageSquareOff : MessageSquarePlus,
        onSelect: () => void toggleFollow(),
      });
    }
  }
  if (copyLink) {
    moreItems.push({ label: "Copy link", icon: Link, onSelect: copyLink });
  }
  if (copyText) {
    moreItems.push({ label: "Copy text", icon: Copy, onSelect: copyText });
  }
  if (!message.deleted) {
    moreItems.push({
      label: "Forward",
      icon: Forward,
      onSelect: () => setShowForwardDialog(true),
    });
  }
  if (channelPins && !message.deleted) {
    moreItems.push({
      label: pinActionLabel(isPinned, channelPins.place),
      icon: isPinned ? PinOff : Pin,
      onSelect: () => channelPins.togglePin(message),
    });
  }
  if (savedMessages && !message.deleted) {
    moreItems.push({
      label: isSaved ? "Unsave message" : "Save message",
      icon: isSaved ? BookmarkMinus : Bookmark,
      onSelect: () => savedMessages.toggleSave(message),
    });
    // Slack's Later: check a saved message off, or bring it back
    if (isSaved) {
      moreItems.push({
        label: isCompleted ? "Move to In progress" : "Mark complete",
        icon: isCompleted ? RotateCcw : CircleCheck,
        onSelect: () => savedMessages.setCompleted(message, !isCompleted),
      });
    }
  }
  if (messageReminders && !message.deleted) {
    moreItems.push({
      label: "Remind me",
      icon: AlarmClock,
      // The times open where the More menu was
      onSelect: () => setReminderMenuAt(moreMenuAt),
    });
  }
  if (onMarkUnread && isRootMessage && !inThreadPanel && !message.deleted) {
    moreItems.push({
      label: "Mark unread",
      icon: MailOpen,
      onSelect: () => onMarkUnread(message.id),
    });
  }
  if (canEdit && !message.deleted) {
    moreItems.push({
      label: "Edit message",
      icon: Pencil,
      onSelect: () => onEdit?.(message.id),
    });
  }
  // Slack's "Hide 2 images", for this reader on this device
  if (mediaToggle && !message.deleted) {
    moreItems.push({
      label: mediaToggle.label,
      icon: mediaToggle.collapsed ? Eye : EyeOff,
      onSelect: mediaToggle.onToggle,
    });
  }
  // Slack's "Remove preview", as the × on the card
  if (onRemoveLinkPreview && !message.deleted) {
    moreItems.push({
      label: "Remove preview",
      icon: X,
      onSelect: onRemoveLinkPreview,
    });
  }
  if (message.edited) {
    moreItems.push({
      label: "View edit history",
      icon: Clock,
      onSelect: handleEditHistory,
    });
  }
  if (author && !message.deleted) {
    moreItems.push({
      label: "Report message",
      icon: Flag,
      onSelect: () => setShowReportDialog(true),
      danger: true,
    });
  }
  if (author && !author.bot && blockedUsers) {
    moreItems.push({
      label: authorBlocked ? `Unblock ${author.name}` : `Block ${author.name}`,
      icon: Ban,
      onSelect: () =>
        void (authorBlocked
          ? blockedUsers.unblock(author)
          : blockedUsers.block(author)),
      danger: !authorBlocked,
    });
  }
  if (isOwnMessage && !message.deleted) {
    moreItems.push({
      label: "Delete message",
      icon: Trash2,
      onSelect: () => {
        keyboardRowRef.current = null;
        setShowDeleteDialog(true);
      },
      danger: true,
    });
  }

  const reminderItems: SidebarRowMenuItem[] = messageReminders
    ? REMINDER_PRESETS.map((preset) => ({
        label: preset.label,
        onSelect: () => void messageReminders.remind(message, preset),
      }))
    : [];

  // Escape or an item chosen puts focus back on the More button
  const afterMenuClose = (restoreFocus: boolean) => {
    if (restoreFocus) moreButtonRef.current?.focus();
    else menuClosedAt.current = Date.now();
  };

  const barButtonClass =
    "inline-flex items-center justify-center rounded py-1 px-1.5 text-gray-500 hover:text-parletto-plum hover:bg-gray-50 cursor-pointer";
  const menuOpen = !!moreMenuAt || !!reminderMenuAt;
  // The picker is outside the message, so the bar stays without the hover
  const barPinned = menuOpen || pickerOpen;

  return (
    // Shown on hover, while a keyboard user is in it or on its message, and
    // while its menu is open
    <span
      className={`hidden sm:flex absolute ${
        placement === "corner"
          ? "right-4 top-0 -translate-y-1/2"
          : "ml-[50px] left-full top-1/2 -translate-y-1/2"
      } pointer-events-none group-hover:opacity-100 group-focus-visible:opacity-100 group-[.picker-open]:opacity-100 has-[:focus-visible]:opacity-100 transition-opacity duration-150 z-50 ${
        barPinned ? "opacity-100" : "opacity-0"
      }`}
    >
      <span
        role="toolbar"
        aria-label="Message actions"
        className="flex gap-1 bg-white rounded-md shadow-sm border border-gray-200 p-1 pointer-events-auto"
      >
        {/* Quick reaction buttons */}
        {quickReactions.map((emoji) => {
          const hasReacted = userHasReacted(emoji);
          const label = hasReacted
            ? `Remove ${emoji} reaction`
            : `React with ${emoji}`;
          return (
            <Tooltip key={emoji} label={label}>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleToggleReaction(emoji);
                }}
                className={`inline-flex items-center justify-center rounded py-1 px-1.5 text-sm hover:bg-gray-100 cursor-pointer ${
                  hasReacted ? "bg-parletto-plum/10" : "text-gray-500"
                }`}
                aria-label={label}
                aria-pressed={hasReacted}
              >
                <ReactionEmoji emoji={emoji} />
              </button>
            </Tooltip>
          );
        })}

        {/* Add reaction button (with emoji picker wrapper) */}
        <div ref={emojiPickerRef} className="inline-flex relative">
          <Tooltip label="Add reaction">
            <button
              ref={addReactionRef}
              type="button"
              onClick={handleToggleEmojiPicker}
              className={barButtonClass}
              aria-label="Add reaction"
              {...{ [REACTION_TRIGGER_ATTR]: "" }}
            >
              <SmilePlus className="w-4 h-4" />
            </button>
          </Tooltip>
          {pickerOpen &&
            pickerPlacement &&
            createPortal(
              <div
                ref={pickerContainerRef}
                className="fixed z-[9999] pointer-events-auto"
                style={{ left: pickerPlacement.left, top: pickerPlacement.top }}
                onClick={(e) => e.stopPropagation()}
              >
                <EmojiPicker
                  theme={emojiTheme}
                  onEmojiClick={handleEmojiClick}
                  {...customEmojiPicker}
                  autoFocusSearch={openedByKeyboard}
                  {...skinTonePicker}
                  previewConfig={{ showPreview: false }}
                  width={pickerPlacement.width}
                  height={pickerPlacement.height}
                />
              </div>,
              pickerPortalTarget(addReactionRef.current)
            )}
        </div>

        {/* Reply in thread button (only show when not in thread panel) */}
        {!inThreadPanel && (
          <Tooltip label="Reply in thread">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleOpenThread();
              }}
              className={barButtonClass}
              aria-label="Reply in thread"
            >
              <MessageSquareReply className="w-4 h-4" />
            </button>
          </Tooltip>
        )}

        {/* The rest of the actions */}
        {moreItems.length > 0 && (
          <Tooltip label="More actions">
            <button
              ref={moreButtonRef}
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (menuOpen || Date.now() - menuClosedAt.current < 300) return;
                const rect = moreButtonRef.current!.getBoundingClientRect();
                setMoreMenuAt({ x: rect.left, y: rect.bottom + 4 });
              }}
              className={barButtonClass}
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </Tooltip>
        )}
      </span>

      {moreMenuAt && (
        <SidebarRowMenu
          label="More actions"
          items={moreItems}
          position={moreMenuAt}
          onClose={(restoreFocus) => {
            setMoreMenuAt(null);
            afterMenuClose(restoreFocus);
          }}
        />
      )}
      {reminderMenuAt && (
        <SidebarRowMenu
          label="Remind me"
          items={reminderItems}
          position={reminderMenuAt}
          onClose={(restoreFocus) => {
            setReminderMenuAt(null);
            afterMenuClose(restoreFocus);
          }}
        />
      )}

      {!message.deleted && (
        <ForwardMessageDialog
          isOpen={showForwardDialog}
          onClose={() => setShowForwardDialog(false)}
          message={message}
        />
      )}
      {author && !message.deleted && (
        <ReportDialog
          isOpen={showReportDialog}
          onClose={() => setShowReportDialog(false)}
          messageId={message.id}
          user={author}
        />
      )}
      {isOwnMessage && !message.deleted && (
        <DeleteMessageDialog
          isOpen={showDeleteDialog}
          onClose={closeDeleteDialog}
          onConfirm={handleDeleteConfirm}
          isDeleting={isDeleting}
        />
      )}
      {message.edited && (
        <EditHistoryDialog
          isOpen={showEditHistoryDialog}
          onClose={() => setShowEditHistoryDialog(false)}
          messageId={message.id}
          channelId={message.channel_id}
        />
      )}
    </span>
  );
};
