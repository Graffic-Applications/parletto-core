import React, { useRef, useEffect, useState, useId, useMemo } from "react";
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
  SquareCode,
  Pin,
  PinOff,
  Bookmark,
  BookmarkMinus,
  CircleCheck,
  RotateCcw,
  AlarmClock,
  MailOpen,
  Forward,
  ChevronDown,
  ChevronRight,
  X,
  Eye,
  EyeOff,
  Flag,
  Ban,
} from "lucide-react";
import type { MediaToggleMenuItem } from "../../lib/utils/collapsibleMedia";
import { useQuickReactions } from "../../lib/hooks/useQuickReactions";
import { SHEET_QUICK_REACTIONS } from "../../lib/utils/recentEmoji";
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
import { isMobileDevice } from "../../lib/utils/browser_detection";
import { holdKeyboardForThreadReply } from "../../lib/utils/threadReplyFocus";
import { useCopyMessageLink } from "../../lib/hooks/useCopyMessageLink";
import { useCopyMessageText } from "../../lib/hooks/useCopyMessageText";
import { useCopyMessageCode } from "../../lib/hooks/useCopyMessageCode";
import { codeBlockLabel } from "../../lib/utils/codeBlocks";
import { messagePlainText } from "../../lib/utils/messagePlainText";
import { useThreadMute } from "../../lib/hooks/useThreadMute";
import { useThreadFollow } from "../../lib/hooks/useThreadFollow";
import {
  pinActionLabel,
  useChannelPins,
} from "../../contexts/ChannelPinsContext";
import { useSavedMessages } from "../../contexts/SavedMessagesContext";
import { useMessageReminders } from "../../contexts/MessageRemindersContext";
import { useBlockedUsers } from "../../contexts/BlockedUsersContext";
import {
  REMINDER_PRESETS,
  ReminderPreset,
} from "../../lib/utils/reminderPresets";

interface MessageBottomSheetProps {
  message: Message;
  currentUserId?: number;
  inThreadPanel?: boolean;
  threadParticipationMuted?: boolean;
  isOpen: boolean;
  onClose: () => void;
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
}

// Tab moves between these, and stays inside the sheet
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Backdrop clicks this soon after opening come from the opening long press
export const BACKDROP_CLICK_GUARD_MS = 300;

export const MessageBottomSheet: React.FC<MessageBottomSheetProps> = ({
  message,
  currentUserId,
  inThreadPanel = false,
  threadParticipationMuted,
  isOpen,
  onClose,
  onReactionUpdate,
  onEdit,
  onDelete,
  onViewThread,
  onThreadMuteChange,
  onMarkUnread,
  onRemoveLinkPreview,
  mediaToggle,
}) => {
  const emojiTheme = useResolvedTheme() === "dark" ? Theme.DARK : Theme.LIGHT;
  // The organization's own emoji, in a "Custom" group
  const customEmojiPicker = useCustomEmojiPicker();
  // Starts on the user's skin tone; a change is saved for every picker
  const skinTonePicker = useSkinTonePicker();
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const pickerContainerRef = useRef<HTMLDivElement>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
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
  const [reminderTimesOpen, setReminderTimesOpen] = useState(false);
  const [codeBlocksOpen, setCodeBlocksOpen] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartY = useRef(0);
  const sheetRef = useRef<HTMLDivElement>(null);
  const openedAtRef = useRef(0);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const previewId = useId();
  const authorName = message.app?.name || message.user?.name || "Unknown User";
  // The first line of its text, cut to one line by CSS
  const preview = useMemo(() => {
    if (message.deleted) return "This message was deleted";
    const firstLine = messagePlainText(message.content ?? "").split("\n")[0];
    return firstLine || message.poll?.question || "Attachment";
  }, [message.deleted, message.content, message.poll?.question]);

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
  const copyCode = useCopyMessageCode(message);
  const channelPins = useChannelPins();
  const isPinned = channelPins?.isPinned(message.id) ?? false;
  const savedMessages = useSavedMessages();
  const isSaved = savedMessages?.isSaved(message.id) ?? false;
  const isCompleted = savedMessages?.isCompleted(message.id) ?? false;
  const messageReminders = useMessageReminders();
  // The user's recent emoji, newest first (the fixed three until there are
  // any), the same on every device
  const quickReactions = useQuickReactions(SHEET_QUICK_REACTIONS);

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
  const handleToggleFollow = async () => {
    onClose();
    await toggleFollow();
  };


  // Open thread panel
  // Copy straight away, while the tap still counts as a user gesture for
  // the clipboard, then close the sheet
  const handleCopyLink = () => {
    copyLink?.();
    setIsClosing(true);
    setIsAnimating(false);
    setTimeout(() => {
      setIsVisible(false);
      setIsClosing(false);
      document.body.style.overflow = "";
      onClose();
    }, 300);
  };

  const handleCopyText = () => {
    copyText?.();
    setIsClosing(true);
    setIsAnimating(false);
    setTimeout(() => {
      setIsVisible(false);
      setIsClosing(false);
      document.body.style.overflow = "";
      onClose();
    }, 300);
  };

  const handleCopyCode = (index: number) => {
    copyCode.copy(index);
    setIsClosing(true);
    setIsAnimating(false);
    setTimeout(() => {
      setIsVisible(false);
      setIsClosing(false);
      document.body.style.overflow = "";
      onClose();
    }, 300);
  };

  const handleTogglePin = () => {
    channelPins?.togglePin(message);
    setIsClosing(true);
    setIsAnimating(false);
    setTimeout(() => {
      setIsVisible(false);
      setIsClosing(false);
      document.body.style.overflow = "";
      onClose();
    }, 300);
  };

  const handleToggleSave = () => {
    savedMessages?.toggleSave(message);
    setIsClosing(true);
    setIsAnimating(false);
    setTimeout(() => {
      setIsVisible(false);
      setIsClosing(false);
      document.body.style.overflow = "";
      onClose();
    }, 300);
  };

  const handleToggleCompleted = () => {
    void savedMessages?.setCompleted(message, !isCompleted);
    closeSheet();
  };

  const handleRemind = (preset: ReminderPreset) => {
    void messageReminders?.remind(message, preset);
    closeSheet();
  };

  const handleToggleMedia = () => {
    mediaToggle?.onToggle();
    closeSheet();
  };

  const handleRemoveLinkPreview = () => {
    onRemoveLinkPreview?.();
    closeSheet();
  };

  const handleMarkUnread = () => {
    onMarkUnread?.(message.id);
    closeSheet();
  };

  // The forward dialog opens once the sheet has slid away
  const handleForward = () => {
    closeSheet();
    setTimeout(() => setShowForwardDialog(true), 300);
  };

  const handleReport = () => {
    closeSheet();
    setTimeout(() => setShowReportDialog(true), 300);
  };

  const handleToggleBlock = () => {
    if (!author) return;
    void (authorBlocked ? blockedUsers?.unblock(author) : blockedUsers?.block(author));
    closeSheet();
  };

  const handleOpenThread = () => {
    if (inThreadPanel) return;
    // The thread opens to reply in it: raise the keyboard now, inside the
    // tap, for its reply composer to take over
    holdKeyboardForThreadReply(message.thread_root_id ?? message.id);
    // Start closing animation, then open thread
    setIsClosing(true);
    setIsAnimating(false);
    setTimeout(() => {
      setIsVisible(false);
      setIsClosing(false);
      document.body.style.overflow = "";
      onClose();
      onViewThread?.(message.id);
    }, 300);
  };

  // Handle emoji picker toggle
  const handleToggleEmojiPicker = () => {
    // On mobile, always open full screen picker
    if (isMobileDevice()) {
      setPickerOpen(true);
    } else {
      setPickerOpen(!pickerOpen);
    }
  };

  // Handle emoji selection
  const handleEmojiClick = (emojiData: EmojiClickData) => {
    const emoji = pickedEmoji(emojiData);
    setPickerOpen(false);
    handleReactAndClose(emoji);
  };

  // Close the sheet while the reaction saves, so the pill is seen landing
  const handleReactAndClose = (emoji: string) => {
    void handleToggleReaction(emoji);
    closeSheet();
  };

  // Close emoji picker when clicking outside (only for inline picker on desktop)
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      // Only handle click outside for inline picker (not full screen on mobile)
      if (isMobileDevice()) return;

      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(event.target as Node) &&
        emojiPickerRef.current &&
        !emojiPickerRef.current.contains(event.target as Node)
      ) {
        setPickerOpen(false);
      }
    };

    if (pickerOpen && !isMobileDevice()) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("touchstart", handleClickOutside);
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
        document.removeEventListener("touchstart", handleClickOutside);
      };
    }
  }, [pickerOpen]);

  // As with Forward: the sheet slid over the open dialog before
  const handleEditHistory = () => {
    closeSheet();
    setTimeout(() => setShowEditHistoryDialog(true), 300);
  };

  // Handle delete confirmation
  const handleDeleteConfirm = async () => {
    if (!onDelete) return;

    setIsDeleting(true);
    try {
      await onDelete(message.id);
      setShowDeleteDialog(false);
      onClose();
    } catch (error) {
      console.error("Failed to delete message:", error);
    } finally {
      setIsDeleting(false);
    }
  };

  // Handle edit
  const handleEdit = () => {
    // Start closing animation, then open edit modal after animation completes
    setIsClosing(true);
    setIsAnimating(false);
    setTimeout(() => {
      setIsVisible(false);
      setIsClosing(false);
      document.body.style.overflow = "";
      onClose();
      onEdit?.(message.id);
    }, 300); // Wait for sheet close animation
  };

  // Handle opening and closing animations
  useEffect(() => {
    if (isOpen) {
      // Opening: reset closing state, make visible, and start opening animation
      setIsClosing(false);
      setIsVisible(true);
      setReminderTimesOpen(false);
      setCodeBlocksOpen(false);
      openedAtRef.current = Date.now();
      document.body.style.overflow = "hidden";
      // Trigger animation after DOM is ready
      const timer = setTimeout(() => {
        setIsAnimating(true);
      }, 10);
      return () => {
        clearTimeout(timer);
      };
    } else if (isVisible) {
      // Closing: start closing animation
      setIsClosing(true);
      setIsAnimating(false);
      // After animation completes, hide and notify parent
      const timer = setTimeout(() => {
        setIsVisible(false);
        setIsClosing(false);
        document.body.style.overflow = "";
        setDragY(0);
        setIsDragging(false);
      }, 300); // Match animation duration
      return () => {
        clearTimeout(timer);
      };
    }
  }, [isOpen, isVisible]);

  // Start the closing animation, then tell the parent
  const closeSheet = () => {
    setIsClosing(true);
    setIsAnimating(false);
    setTimeout(() => {
      setIsVisible(false);
      setIsClosing(false);
      document.body.style.overflow = "";
      onClose();
    }, 300);
  };

  // Move focus into the sheet when it opens, and give it back on close
  // unless something else (an edit or delete dialog) has taken it
  useEffect(() => {
    if (isVisible) {
      const active = document.activeElement;
      returnFocusRef.current =
        active instanceof HTMLElement && active !== document.body ? active : null;
      sheetRef.current?.focus();
      return;
    }
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    const focusLost =
      !document.activeElement || document.activeElement === document.body;
    if (target && target.isConnected && focusLost) {
      target.focus();
    }
  }, [isVisible]);

  // Tab and Shift+Tab wrap around inside the sheet, so focus can't reach
  // the page behind it
  const trapTab = (event: KeyboardEvent) => {
    const sheet = sheetRef.current;
    if (!sheet || pickerOpen) return;
    const active = document.activeElement;
    // Another dialog (edit history) over the sheet keeps its own focus
    if (active && active !== document.body && !sheet.contains(active)) return;
    const focusable = Array.from(
      sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const atSheet = active === sheet || !active || active === document.body;
    if (event.shiftKey && (active === first || atSheet)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || atSheet)) {
      event.preventDefault();
      first.focus();
    }
  };

  // Escape closes the emoji picker first, then the sheet. It is left alone
  // while another dialog (edit history) has focus, so that one closes alone.
  useEffect(() => {
    if (!isVisible || isClosing) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        trapTab(event);
        return;
      }
      if (event.key !== "Escape") return;
      if (pickerOpen) {
        event.preventDefault();
        setPickerOpen(false);
        return;
      }
      const active = document.activeElement;
      const focusInSheet =
        !active ||
        active === document.body ||
        !!sheetRef.current?.contains(active);
      if (!focusInSheet) return;
      event.preventDefault();
      closeSheet();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  });

  // Handle drag gestures
  const handleTouchStart = (e: React.TouchEvent) => {
    if (!isOpen) return;
    e.stopPropagation();
    dragStartY.current = e.touches[0].clientY;
    setDragY(0); // Reset drag position when starting
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging || !isOpen) return;

    e.stopPropagation();
    const currentY = e.touches[0].clientY;
    const deltaY = currentY - dragStartY.current;

    // Only allow dragging down (positive deltaY)
    if (deltaY > 0) {
      setDragY(deltaY);
      // Prevent scrolling while dragging
      e.preventDefault();
    }
  };

  const handleTouchEnd = (e?: React.TouchEvent) => {
    if (!isDragging) return;

    if (e) {
      e.stopPropagation();
    }

    const sheetHeight = sheetRef.current?.offsetHeight || 0;
    const dismissThreshold = sheetHeight * 0.3; // Dismiss if dragged 30% of sheet height

    if (dragY > dismissThreshold) {
      // Dismiss the sheet with animation
      setIsAnimating(false);
      setIsClosing(true);
      setTimeout(() => {
        setIsVisible(false);
        setIsClosing(false);
        document.body.style.overflow = "";
        setDragY(0);
        setIsDragging(false);
        onClose();
      }, 300); // Wait for animation to complete
    } else {
      // Snap back
      setDragY(0);
    }

    setIsDragging(false);
  };

  const MenuItem = ({
    icon: Icon,
    label,
    onClick,
    variant = "default",
  }: {
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    onClick: () => void;
    variant?: "default" | "danger";
  }) => (
    <button
      onClick={onClick}
      className={`flex items-center gap-3 w-full px-4 py-3 text-left hover:bg-gray-50 active:bg-gray-100 transition-colors ${
        variant === "danger" ? "text-error" : "text-gray-900"
      }`}
    >
      <Icon className="w-5 h-5" />
      <span className="text-base">{label}</span>
    </button>
  );

  // Render dialogs separately so they persist even when sheet is closed
  const dialogs = (
    <>
      <DeleteMessageDialog
        isOpen={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        onConfirm={handleDeleteConfirm}
        isDeleting={isDeleting}
      />
      <EditHistoryDialog
        isOpen={showEditHistoryDialog}
        onClose={() => setShowEditHistoryDialog(false)}
        messageId={message.id}
        channelId={message.channel_id}
      />
      <ForwardMessageDialog
        isOpen={showForwardDialog}
        onClose={() => setShowForwardDialog(false)}
        message={message}
      />
      {author && (
        <ReportDialog
          isOpen={showReportDialog}
          onClose={() => setShowReportDialog(false)}
          messageId={message.id}
          user={author}
        />
      )}
    </>
  );

  // Keep rendering during closing animation
  if (!isVisible) {
    // Still render dialogs even when sheet is not visible
    return createPortal(dialogs, document.body);
  }

  const bottomSheet = (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 bg-black/50 z-50 sm:hidden ${
          isDragging ? "" : "transition-opacity duration-300"
        }`}
        style={{
          opacity: isDragging
            ? Math.max(0, 1 - dragY / 300) // Fade out as sheet is dragged down
            : isClosing
            ? 0
            : isAnimating
            ? 1
            : 0,
        }}
        onClick={() => {
          // Ignore the click synthesized from the long press that opened us
          if (Date.now() - openedAtRef.current < BACKDROP_CLICK_GUARD_MS) {
            return;
          }
          closeSheet();
        }}
      />

      {/* Bottom Sheet */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${titleId} ${previewId}`}
        tabIndex={-1}
        className={`fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl shadow-2xl z-60 sm:hidden max-h-[80vh] pb-safe flex flex-col outline-none ${
          isDragging ? "" : "transition-transform duration-300 ease-out"
        }`}
        style={{
          transform: isDragging
            ? `translateY(${dragY}px)`
            : isClosing
            ? "translateY(100%)"
            : isAnimating
            ? "translateY(0)"
            : "translateY(100%)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Handle bar and Header - draggable area */}
        <div
          className="touch-none cursor-grab active:cursor-grabbing select-none"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className="flex justify-center pt-3 pb-2">
            <div className="w-12 h-1 bg-gray-300 rounded-full" />
          </div>

          {/* Header: which message this is, as in Slack, since the sheet
              covers the message that was pressed */}
          <div className="flex items-center justify-between gap-2 px-4 pb-2 border-b border-gray-200">
            <div className="min-w-0 flex-1">
              <h3 id={titleId} className="truncate text-base font-semibold text-gray-900">
                <span className="sr-only">Message options: </span>
                {authorName}
              </h3>
              <p
                id={previewId}
                data-testid="message-sheet-preview"
                className="truncate text-sm text-gray-600"
              >
                {preview}
              </p>
            </div>
            {/* 44px tap on a phone; the header's two lines are 44px tall */}
            <button
              onClick={closeSheet}
              className="p-3 -mr-3 text-gray-400 hover:text-gray-600 md:p-2 md:-mr-2"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="overflow-y-auto flex-1">
          {/* Quick reactions */}
          <div className="px-4 py-3 border-b border-gray-100">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-sm font-medium text-gray-700">
                Quick reactions
              </span>
            </div>
            {/* Six and the picker fit a 390px phone: each gives up a
                little of its 48px when it must */}
            <div className="flex gap-2">
              {quickReactions.map((emoji) => {
                const hasReacted = userHasReacted(emoji);
                return (
                  <button
                    key={emoji}
                    onClick={() => handleReactAndClose(emoji)}
                    aria-label={`React with ${emoji}`}
                    aria-pressed={hasReacted}
                    className={`flex items-center justify-center flex-1 min-w-0 max-w-12 aspect-square rounded-lg text-2xl transition-colors ${
                      hasReacted
                        ? "bg-parletto-plum/10 border-2 border-parletto-plum"
                        : "bg-gray-50 border-2 border-transparent hover:bg-gray-100"
                    }`}
                  >
                    <ReactionEmoji emoji={emoji} />
                  </button>
                );
              })}
              <div
                ref={emojiPickerRef}
                className="relative flex-1 min-w-0 max-w-12 aspect-square"
              >
                <button
                  onClick={handleToggleEmojiPicker}
                  aria-label="More reactions"
                  className="flex items-center justify-center w-full h-full rounded-lg bg-gray-50 border-2 border-transparent hover:bg-gray-100 transition-colors"
                >
                  <SmilePlus className="w-5 h-5 text-gray-600" />
                </button>
                {pickerOpen && !isMobileDevice() && (
                  <div
                    ref={pickerContainerRef}
                    className="absolute bottom-full right-0 mb-2 z-[9999]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <EmojiPicker
                      theme={emojiTheme}
                      onEmojiClick={handleEmojiClick}
                      {...customEmojiPicker}
                      autoFocusSearch={false}
                      {...skinTonePicker}
                      previewConfig={{ showPreview: false }}
                      width={350}
                      height={400}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Menu items */}
          <div className="py-2">
            {!inThreadPanel && (
              <MenuItem
                icon={MessageSquareReply}
                label="Reply in thread"
                onClick={handleOpenThread}
              />
            )}

            {isRootMessage && !inThreadPanel && (
              <MenuItem
                icon={isMuted === true ? BellOff : Bell}
                label={
                  isMuted === undefined
                    ? "Thread notifications"
                    : isMuted
                      ? "Turn on thread notifications"
                      : "Turn off thread notifications"
                }
                onClick={handleToggleThreadMute}
              />
            )}

            {/* Follow a thread without replying, or leave one (PCORE-858) */}
            {isRootMessage &&
              !inThreadPanel &&
              currentUserId !== undefined &&
              !message.deleted && (
                <MenuItem
                  icon={following ? MessageSquareOff : MessageSquarePlus}
                  label={following ? "Unfollow thread" : "Follow thread"}
                  onClick={handleToggleFollow}
                />
              )}

            {copyLink && (
              <MenuItem
                icon={Link}
                label="Copy link"
                onClick={handleCopyLink}
              />
            )}

            {copyText && (
              <MenuItem
                icon={Copy}
                label="Copy text"
                onClick={handleCopyText}
              />
            )}

            {/* One code block copies straight away; several open a list of
                their first lines (PCORE-908) */}
            {copyCode.blocks.length === 1 && (
              <MenuItem
                icon={SquareCode}
                label="Copy code"
                onClick={() => handleCopyCode(0)}
              />
            )}

            {copyCode.blocks.length > 1 && (
              <>
                <button
                  onClick={() => setCodeBlocksOpen(!codeBlocksOpen)}
                  aria-expanded={codeBlocksOpen}
                  className="flex items-center gap-3 w-full px-4 py-3 text-left hover:bg-gray-50 active:bg-gray-100 transition-colors text-gray-900"
                >
                  <SquareCode className="w-5 h-5" />
                  <span className="text-base flex-1">Copy code</span>
                  {codeBlocksOpen ? (
                    <ChevronDown className="w-4 h-4 text-gray-400" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-gray-400" />
                  )}
                </button>
                {codeBlocksOpen && (
                  <div role="group" aria-label="Copy code">
                    {copyCode.blocks.map((block, index) => (
                      <button
                        key={index}
                        onClick={() => handleCopyCode(index)}
                        className="block w-full pl-12 pr-4 py-2.5 text-left text-sm font-mono text-gray-700 truncate hover:bg-gray-50 active:bg-gray-100"
                      >
                        {codeBlockLabel(block)}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {!message.deleted && (
              <MenuItem
                icon={Forward}
                label="Forward"
                onClick={handleForward}
              />
            )}

            {channelPins && !message.deleted && (
              <MenuItem
                icon={isPinned ? PinOff : Pin}
                label={pinActionLabel(isPinned, channelPins.place)}
                onClick={handleTogglePin}
              />
            )}

            {savedMessages && !message.deleted && (
              <MenuItem
                icon={isSaved ? BookmarkMinus : Bookmark}
                label={isSaved ? "Unsave message" : "Save message"}
                onClick={handleToggleSave}
              />
            )}

            {savedMessages && !message.deleted && isSaved && (
              <MenuItem
                icon={isCompleted ? RotateCcw : CircleCheck}
                label={isCompleted ? "Move to In progress" : "Mark complete"}
                onClick={handleToggleCompleted}
              />
            )}

            {messageReminders && !message.deleted && (
              <>
                <button
                  onClick={() => setReminderTimesOpen(!reminderTimesOpen)}
                  aria-expanded={reminderTimesOpen}
                  className="flex items-center gap-3 w-full px-4 py-3 text-left hover:bg-gray-50 active:bg-gray-100 transition-colors text-gray-900"
                >
                  <AlarmClock className="w-5 h-5" />
                  <span className="text-base flex-1">Remind me</span>
                  {reminderTimesOpen ? (
                    <ChevronDown className="w-4 h-4 text-gray-400" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-gray-400" />
                  )}
                </button>
                {reminderTimesOpen && (
                  <div role="group" aria-label="Remind me">
                    {REMINDER_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        onClick={() => handleRemind(preset)}
                        className="block w-full pl-12 pr-4 py-2.5 text-left text-base text-gray-700 hover:bg-gray-50 active:bg-gray-100"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {onMarkUnread && isRootMessage && !inThreadPanel && !message.deleted && (
              <MenuItem
                icon={MailOpen}
                label="Mark unread"
                onClick={handleMarkUnread}
              />
            )}

            {canEdit && !message.deleted && (
              <MenuItem
                icon={Pencil}
                label="Edit message"
                onClick={handleEdit}
              />
            )}

            {mediaToggle && !message.deleted && (
              <MenuItem
                icon={mediaToggle.collapsed ? Eye : EyeOff}
                label={mediaToggle.label}
                onClick={handleToggleMedia}
              />
            )}

            {onRemoveLinkPreview && !message.deleted && (
              <MenuItem
                icon={X}
                label="Remove preview"
                onClick={handleRemoveLinkPreview}
              />
            )}

            {isOwnMessage && !message.deleted && (
              <MenuItem
                icon={Trash2}
                label="Delete message"
                onClick={() => {
                  // Start closing animation, then open delete dialog after animation completes
                  setIsClosing(true);
                  setIsAnimating(false);
                  setTimeout(() => {
                    setIsVisible(false);
                    setIsClosing(false);
                    document.body.style.overflow = "";
                    onClose();
                    setShowDeleteDialog(true);
                  }, 300); // Wait for sheet close animation
                }}
                variant="danger"
              />
            )}

            {message.edited && (
              <MenuItem
                icon={Clock}
                label="View edit history"
                onClick={handleEditHistory}
              />
            )}

            {author && !message.deleted && (
              <MenuItem
                icon={Flag}
                label="Report message"
                onClick={handleReport}
                variant="danger"
              />
            )}

            {author && !author.bot && blockedUsers && (
              <MenuItem
                icon={Ban}
                label={authorBlocked ? `Unblock ${author.name}` : `Block ${author.name}`}
                onClick={handleToggleBlock}
                variant={authorBlocked ? "default" : "danger"}
              />
            )}
          </div>
        </div>
      </div>
    </>
  );

  // Full screen emoji picker for mobile
  const fullScreenEmojiPicker = pickerOpen && isMobileDevice() && (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 z-[100] transition-opacity duration-300"
        onClick={() => setPickerOpen(false)}
      />
      {/* Full screen picker */}
      <div
        className="fixed inset-0 z-[101] p-safe flex flex-col bg-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 flex-shrink-0">
          <h3 className="text-lg font-semibold text-gray-900">Choose emoji</h3>
          <button
            onClick={() => setPickerOpen(false)}
            // 44px tap on a phone; -my-2 keeps the header's height
            className="p-3 -my-2 -mr-3 text-gray-400 hover:text-gray-600 md:p-2 md:my-0 md:-mr-2"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {/* Emoji picker container */}
        <div className="flex-1 overflow-hidden">
          <EmojiPicker
            theme={emojiTheme}
            onEmojiClick={handleEmojiClick}
            {...customEmojiPicker}
            autoFocusSearch={true}
            {...skinTonePicker}
            previewConfig={{ showPreview: false }}
            width="100%"
            height="100%"
          />
        </div>
      </div>
    </>
  );

  // Render both sheet and dialogs to document.body using portal
  return createPortal(
    <>
      {bottomSheet}
      {fullScreenEmojiPicker}
      {dialogs}
    </>,
    document.body
  );
};
