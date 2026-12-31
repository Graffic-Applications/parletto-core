import React, {
  useCallback,
  useLayoutEffect,
  useContext,
  useRef,
  useState,
  useEffect,
  useId,
  useMemo,
} from "react";
import { Message as MessageType } from "../../types";
import { useAuth } from "../../contexts/AuthContext";
import { useOptionalOrganization } from "../../contexts/OrganizationContext";
import { messagesService } from "../../lib/services/messages";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import { toast } from "sonner";
import { MessageContextMenu } from "./MessageContextMenu";
import { MessageBottomSheet } from "./MessageBottomSheet";
import { DeletedMessageDialog } from "../dialogs/DeletedMessageDialog";
import { UserPopover } from "../ui/UserPopover";
import { UserAvatar } from "../ui/UserAvatar";
import { LinkPreviewCard } from "./LinkPreviewCard";
import { MessageUnfurlCard } from "./MessageUnfurlCard";
import { useLongPress } from "../../lib/hooks/useLongPress";
import { hapticTick } from "../../lib/utils/haptics";
import { useSwipeToReply } from "../../lib/hooks/useSwipeToReply";
import { holdKeyboardForThreadReply } from "../../lib/utils/threadReplyFocus";
import {
  formatGutterTime,
  formatMessageTime,
  formatRelativeTime,
} from "../../lib/utils/dateFormatting";
import { useTimeFormat } from "../../lib/utils/timeFormat";
import { MessageTimeLink } from "./MessageTimeLink";
import { EditedMarker } from "./EditedMarker";
import { PollCard } from "./PollCard";
import { MessageButtons } from "./MessageButtons";
import { ForwardedMessageCard } from "./ForwardedMessageCard";
import { ThreadBroadcastLine } from "./ThreadBroadcastLine";
import { Bookmark, MessageSquareReply, Pin, Webhook } from "lucide-react";
import { useSavedMessages } from "../../contexts/SavedMessagesContext";
import { useChannelPins } from "../../contexts/ChannelPinsContext";
import { useBlockedUsers } from "../../contexts/BlockedUsersContext";
import { useCustomEmoji } from "../../contexts/CustomEmojiContext";
import { renderCustomEmoji } from "../../lib/utils/customEmoji";
import { isEmojiOnly, JUMBO_EMOJI_CLASS } from "../../lib/utils/emojiOnly";
import { highlightKeywords } from "../../lib/utils/keywordHighlight";
import {
  hasGroupMention,
  markOwnMentions,
  useOwnMentionGroups,
} from "../../lib/utils/ownMentions";
import { ReactionPill } from "./ReactionPill";
import { ReactionUsersSheet } from "./ReactionUsersSheet";
import { ChannelPreviewContext } from "../../contexts/ChannelPreviewContext";
import { isSystemMessage } from "../../lib/utils/messageKind";
import { parseHtmlInert } from "../../lib/utils/inertHtml";
import { openOwnLinksInPlace } from "../../lib/utils/messageLinks";
import {
  clickedPhotoIndex,
  layoutImageGalleries,
} from "../../lib/utils/imageGallery";
import { useAudioAttachmentPlayers } from "./AudioAttachmentPlayers";
import { useCodeBlockCopyButtons } from "./CodeBlockCopy";
import { useVideoAttachmentSpeeds } from "./VideoAttachmentSpeeds";
import { createPortal } from "react-dom";
import { MediaToggle } from "./MediaToggle";
import { useCollapsedMedia } from "../../lib/hooks/useCollapsedMedia";
import { useCollapsedLongText } from "../../lib/hooks/useCollapsedLongText";
import {
  MEDIA_TOGGLE_HOST,
  mediaNoun,
  mediaSummary,
  previewDomain,
  withMediaToggle,
} from "../../lib/utils/collapsibleMedia";
import type { ViewerImage } from "../dialogs/ImageDialog";
import { MESSAGE_ROW_FOCUS_CLASS } from "../../lib/utils/messageFocus";

// So a message without choices passes the same list on every render
const NO_CHOICES: never[] = [];
const NO_REACTION_USERS: never[] = [];

// One string so it can be found in the built bundle
export const SYSTEM_MESSAGE_MARKER = "data-system-message";

// The text of a system line: the server escapes it, so this only drops the
// rich-text wrapper around it
const systemMessageText = (html: string): string =>
  parseHtmlInert(html).textContent?.trim() ?? "";

// Below Tailwind's sm, where the hover toolbar is hidden and the sheet shows
export const PHONE_LAYOUT_QUERY = "(max-width: 639.98px)";

// A long press or an Alt+click on these keeps its own behaviour (a link's or
// an image's native menu, a button's tap)
const NATIVE_PRESS_SELECTOR =
  "a[href], img, video, audio, button, input, textarea, select, label, [role='button'], [contenteditable='true']";

const hasTextSelection = (): boolean => {
  const selection = window.getSelection?.();
  return !!selection && !selection.isCollapsed && selection.toString() !== "";
};

// Whether a long press here should open the message sheet: phones only,
// not on a link, image or control, and not while text is selected
export const longPressOpensSheet = (e: TouchEvent | MouseEvent): boolean => {
  if (typeof window.matchMedia !== "function") return false;
  if (!window.matchMedia(PHONE_LAYOUT_QUERY).matches) return false;
  const target = e.target;
  if (target instanceof Element && target.closest(NATIVE_PRESS_SELECTOR)) {
    return false;
  }
  return !hasTextSelection();
};

const SystemMessageLine: React.FC<{
  message: MessageType;
  time: string;
  compact: boolean;
}> = ({ message, time, compact }) => {
  const text = useMemo(() => systemMessageText(message.content), [message.content]);
  return (
    // Lined up with the text of the messages around it (p-4, a 36px avatar
    // and a 12px gap); Compact has no avatars, so at the left
    <article
      aria-label={`${text}, ${time}`}
      className={`${
        compact ? "pl-4" : "pl-16"
      } pr-4 py-1 text-sm text-gray-500 flex flex-wrap items-baseline gap-x-2 min-w-0 break-words [overflow-wrap:anywhere] ${MESSAGE_ROW_FOCUS_CLASS}`}
      data-message-id={message.id}
      {...{ [SYSTEM_MESSAGE_MARKER]: message.kind }}
    >
      <span>{text}</span>
      <time className="text-xs text-gray-400" dateTime={message.created_at}>
        {time}
      </time>
    </article>
  );
};

interface MessageProps {
  message: MessageType;
  isHighlighted?: boolean;
  currentUserId?: number;
  currentUserPhotoUrl?: string;
  organizationId?: number;
  isOrganizationOwner?: boolean;
  inThreadPanel?: boolean;
  threadParticipationMuted?: boolean;
  onEdit?: (messageId: number) => void;
  onDelete?: (messageId: number) => Promise<void>;
  onReact?: (messageId: number, emoji: string) => Promise<void>;
  onViewThread?: (messageId: number) => Promise<void>;
  // downloadUrl: the attachment link, which opens outside the app too
  onImageClick?: (images: ViewerImage[], index: number) => void;
  onThreadMuteChange?: (muted: boolean) => Promise<void>;
  // "Mark unread" from here on; only channel messages in the list get it
  onMarkUnread?: (messageId: number) => void;
  // Grouped under the previous message from the same person
  // (groupMessages): no avatar or name, the time in the gutter on hover
  isContinuation?: boolean;
  // The next message is grouped under this one, so it sits closer
  hasContinuation?: boolean;
}

export const Message: React.FC<MessageProps> = ({
  message,
  isHighlighted = false,
  currentUserId,
  currentUserPhotoUrl,
  organizationId,
  isOrganizationOwner = false,
  inThreadPanel = false,
  threadParticipationMuted,
  onEdit,
  onDelete,
  onReact,
  onViewThread,
  onImageClick,
  onThreadMuteChange,
  onMarkUnread,
  isContinuation = false,
  hasContinuation = false,
}) => {
  const [showDeletedDialog, setShowDeletedDialog] = useState(false);
  const [showBottomSheet, setShowBottomSheet] = useState(false);
  // The reaction whose people are listed (a long press on its pill)
  const [reactionUsersEmoji, setReactionUsersEmoji] = useState<string | null>(
    null
  );
  const closeReactionUsers = useCallback(() => setReactionUsersEmoji(null), []);
  const reactionUsers =
    message.reactions?.find((r) => r.emoji === reactionUsersEmoji)?.users ??
    NO_REACTION_USERS;
  // Everyone took theirs back while it was open: nothing left to list
  const reactionGone =
    reactionUsersEmoji !== null && reactionUsers.length === 0;
  useEffect(() => {
    if (reactionGone) setReactionUsersEmoji(null);
  }, [reactionGone]);
  // A blocked person's message shows collapsed until clicked
  const [revealed, setRevealed] = useState(false);
  const messageContentRef = useRef<HTMLDivElement | null>(null);
  // The text, read out after the author and time when the row has focus
  const textId = useId();
  // Previewing a channel before joining it: nothing to act on
  const readOnly = useContext(ChannelPreviewContext);

  // Always call hooks - ThreadPanel is wrapped with providers
  const { user: contextUser } = useAuth();
  const savedMessages = useSavedMessages();
  const blockedUsers = useBlockedUsers();
  const isSaved =
    !message.deleted && (savedMessages?.isSaved(message.id) ?? false);
  // Pinned in its channel: "Pinned by Ada" above it and a tint, as in Slack
  const channelPins = useChannelPins();
  const pin = message.deleted ? undefined : channelPins?.pinFor(message.id);
  // :name: of the organization's custom emoji shows the image
  const { byName: customEmojis, standardAliases } = useCustomEmoji();
  // The viewer's notification keywords are marked, links to this server
  // open in place, and several photos show as a grid
  const keywords = contextUser?.notification_keywords;
  // Mentions of the viewer get the highlighted chip (PCORE-916)
  const ownName = contextUser?.name;
  const ownGroups = useOwnMentionGroups(
    contextUser?.id,
    hasGroupMention(message.content)
  );
  const renderedHtml = useMemo(
    () =>
      layoutImageGalleries(
        openOwnLinksInPlace(
          highlightKeywords(
            markOwnMentions(
              renderCustomEmoji(message.content, customEmojis, standardAliases),
              { name: ownName, groups: ownGroups }
            ),
            keywords
          )
        )
      ),
    [
      message.content,
      customEmojis,
      standardAliases,
      keywords,
      ownName,
      ownGroups,
    ]
  );
  // Only emoji, up to 23 of them, show large, as Slack's jumbomoji
  const emojiOnly = useMemo(
    () => !message.forwarded && isEmojiOnly(renderedHtml),
    [renderedHtml, message.forwarded]
  );
  const organizationContext = useOptionalOrganization();
  // The reader can hide its images, video and link preview, on this device
  // only, as Slack's collapse chevron (PCORE-903)
  const { collapsed: mediaCollapsed, toggle: toggleMedia } = useCollapsedMedia(
    contextUser?.id ?? currentUserId,
    organizationContext?.currentOrganization?.id ?? organizationId,
    message.id,
    message.channel_id
  );
  const { html: contentHtml, media } = useMemo(
    () => withMediaToggle(renderedHtml, mediaCollapsed),
    [renderedHtml, mediaCollapsed]
  );
  // Where the toggle goes in the rendered HTML, found again whenever it is
  // replaced
  const [mediaToggleHost, setMediaToggleHost] = useState<HTMLElement | null>(
    null
  );

  // A long press on a phone opens the action sheet
  const longPressHandlers = useLongPress({
    shouldStart: longPressOpensSheet,
    onLongPress: (e) => {
      // Text selected while the finger was down: the press was for that
      if (readOnly || !longPressOpensSheet(e)) return;
      e.preventDefault();
      hapticTick("impact");
      setShowBottomSheet(true);
    },
  });

  // On a touch screen, a swipe to the right replies in the message's
  // thread, as "Reply in thread" in the sheet does: the thread opens with
  // its reply composer focused. In the channel only, and not while the
  // long press's sheet is up.
  const swipeToReply = useSwipeToReply({
    enabled:
      !inThreadPanel &&
      !readOnly &&
      !!onViewThread &&
      !message.deleted &&
      !showBottomSheet,
    onReply: () => {
      holdKeyboardForThreadReply(message.thread_root_id ?? message.id);
      void onViewThread?.(message.id);
    },
  });

  // The organization's switch overrides the user's own setting
  // The author's × hides the card at once; the link_preview broadcast
  // clears it for everyone else
  const [removedPreviewUrl, setRemovedPreviewUrl] = useState<string | null>(
    null
  );
  const linkPreviewsOn =
    !message.deleted &&
    organizationContext?.currentOrganization?.link_previews_enabled !== false &&
    contextUser?.show_link_previews !== false;
  const showLinkPreview =
    linkPreviewsOn &&
    !!message.link_preview &&
    message.link_preview.url !== removedPreviewUrl;
  // A link to a message gets the quoted message instead, under the same
  // switches and ×
  const messageUnfurlUrl =
    linkPreviewsOn && message.message_unfurl_url !== removedPreviewUrl
      ? message.message_unfurl_url
      : null;
  // The author removes it, as in Slack, and so does an organization owner,
  // from anyone's message, an app's too
  const viewerId = currentUserId ?? contextUser?.id;
  const canRemoveLinkPreview =
    !readOnly &&
    (isOrganizationOwner ||
      (!message.app && viewerId !== undefined && viewerId === message.user_id));

  const removeLinkPreview = async () => {
    const url = message.link_preview?.url ?? message.message_unfurl_url;
    if (!url) return;
    setRemovedPreviewUrl(url);
    try {
      await messagesService.removeLinkPreview(message.channel_id, message.id);
    } catch (err) {
      setRemovedPreviewUrl(null);
      toast.error(extractErrorMessage(err, "Could not remove the link preview."));
    }
  };

  // A link preview's own line while hidden: its domain
  const previewUrl = showLinkPreview
    ? message.link_preview?.url
    : (messageUnfurlUrl ?? undefined);
  // The menus' "Hide 2 images" / "Hide preview", the message's media first
  const mediaToggleNoun = media ? mediaNoun(media) : previewUrl ? "preview" : null;
  const menuToggleMedia =
    mediaToggleNoun && !message.deleted
      ? {
          label: `${mediaCollapsed ? "Show" : "Hide"} ${mediaToggleNoun}`,
          collapsed: mediaCollapsed,
          onToggle: toggleMedia,
        }
      : undefined;

  // "Remove preview" in the menus, while a card shows
  const menuRemoveLinkPreview =
    canRemoveLinkPreview && (showLinkPreview || !!messageUnfurlUrl)
      ? () => void removeLinkPreview()
      : undefined;

  // The thread bell: the prop if given, else what the server
  // sent with the message; not being in the thread counts as muted
  const threadMuted =
    threadParticipationMuted ??
    (message.thread_participation_muted === undefined
      ? undefined
      : (message.thread_participation_muted ?? true));

  const hasThread =
    message.thread_root_id === null && (message.reply_count || 0) > 0;
  // Replies the user hasn't seen, as in Slack: "N replies · M new" until
  // they open the thread, whether or not they have read the channel
  const threadUnread = message.thread_unread_count ?? 0;

  // Use current user's photo from auth context if this is the current user's message
  // Fall back to prop if context is not available
  const isCurrentUser = currentUserId === message.user_id;
  const displayPhotoUrl =
    isCurrentUser && (contextUser?.photo_url || currentUserPhotoUrl)
      ? contextUser?.photo_url || currentUserPhotoUrl
      : message.user?.photo_url;
  // A photo that fails to load (an expired link after a long session,
  // say) shows the initial instead of a blank circle
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
  const showPhoto = !!displayPhotoUrl && displayPhotoUrl !== failedPhotoUrl;

  // Posted by an incoming webhook: its name, no user
  const app = message.app;
  const authorName = app?.name || message.user?.name || "Unknown User";
  // Re-renders the times below when the 12/24-hour setting changes
  useTimeFormat();
  const time = formatMessageTime(message.created_at);
  // A revealed message from someone blocked shows who it is from, as the
  // one above it may still be collapsed
  const continuation =
    isContinuation && !blockedUsers?.isBlocked(message.user_id);
  // Settings → Appearance → Message display: no avatars, the name and time
  // inline before the text, and tighter rows, as Slack's Compact
  const compact = contextUser?.message_display === "compact";

  // Set up image click handlers
  useEffect(() => {
    if (!onImageClick || !messageContentRef.current) return;

    const handleImageClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // Every image in the message, so the viewer can move between them,
      // those past a gallery's "+N" too
      const imgs = Array.from(
        container.querySelectorAll<HTMLImageElement>(
          "img.attachment__preview-image"
        )
      );
      const index = clickedPhotoIndex(target, imgs);
      if (index !== undefined) {
        e.preventDefault();
        e.stopPropagation();

        const images = imgs.map((img) => ({
          url: img.src,
          downloadUrl:
            img
              .closest("figure.attachment")
              ?.querySelector<HTMLAnchorElement>("a.attachment__fallback")
              ?.getAttribute("href") ?? undefined,
          filename: img.alt || undefined,
        }));

        onImageClick(images, index);
      }
    };

    // Attach click handler to the message content container
    const container = messageContentRef.current;
    container.addEventListener("click", handleImageClick);

    return () => {
      container.removeEventListener("click", handleImageClick);
    };
  }, [onImageClick, contentHtml]);

  useLayoutEffect(() => {
    setMediaToggleHost(
      media
        ? (messageContentRef.current?.querySelector<HTMLElement>(
            `[${MEDIA_TOGGLE_HOST}]`
          ) ?? null)
        : null
    );
  }, [contentHtml, media]);

  // Audio attachments (voice clips) get a player with a waveform
  const audioPlayers = useAudioAttachmentPlayers(messageContentRef, contentHtml);
  // A Copy button over each code block (PCORE-908)
  const codeCopyButtons = useCodeBlockCopyButtons(messageContentRef, contentHtml);
  // Video attachments get the same speed button, over the frame
  const videoSpeeds = useVideoAttachmentSpeeds(messageContentRef, contentHtml);
  // A very long message folds to its first lines with "Show more" (PCORE-915)
  const longText = useCollapsedLongText(
    messageContentRef,
    message.deleted ? "" : contentHtml
  );

  // "Bo joined #General": one muted line with its time, no avatar, actions
  // or thread, so a run of joins stacks up compactly
  if (isSystemMessage(message)) {
    if (message.deleted) return null;
    return (
      <SystemMessageLine message={message} time={time} compact={compact} />
    );
  }

  // From someone the viewer blocked: one muted line, no name, avatar,
  // content or actions, until they choose to see it
  if (
    !revealed &&
    !message.deleted &&
    !app &&
    blockedUsers?.isBlocked(message.user_id)
  ) {
    return (
      <article
        aria-label={`Message from a blocked user, ${time}`}
        className={`${
          compact ? "pl-4" : "pl-16"
        } pr-4 py-1 text-sm text-gray-500 flex flex-wrap items-baseline gap-x-2 ${MESSAGE_ROW_FOCUS_CLASS}`}
        data-message-id={message.id}
        data-blocked-message
      >
        <button
          type="button"
          onClick={() => setRevealed(true)}
          className="italic hover:text-gray-700 hover:underline cursor-pointer min-h-11 md:min-h-0"
        >
          Message from a blocked user
        </button>
        <time className="text-xs text-gray-400" dateTime={message.created_at}>
          {time}
        </time>
      </article>
    );
  }

  // Alt+click (Option+click) on the row marks the channel unread from this
  // message, as Slack and "Mark unread" in its menu do. Links, buttons,
  // reactions, images and the thread footer keep their own click, and a
  // text selection is left alone.
  const canMarkUnread =
    !!onMarkUnread &&
    !readOnly &&
    !inThreadPanel &&
    !message.deleted &&
    message.thread_root_id === null;
  const handleRowClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!canMarkUnread || !e.altKey) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    const target = e.target as Element;
    // From a menu or dialog portaled out of the row
    if (!e.currentTarget.contains(target)) return;
    const interactive = target.closest(NATIVE_PRESS_SELECTOR);
    if (interactive && e.currentTarget.contains(interactive)) {
      // Alt+click on a link would download it instead
      if (interactive.closest("a[href]")) e.preventDefault();
      return;
    }
    if (hasTextSelection()) return;
    e.preventDefault();
    onMarkUnread(message.id);
  };

  // Context menu - show for all messages, unless previewing
  const contextMenu = !readOnly && (
    <MessageContextMenu
      message={message}
      currentUserId={currentUserId}
      inThreadPanel={inThreadPanel}
      threadParticipationMuted={threadMuted}
      placement={continuation ? "corner" : "after-time"}
      onReactionUpdate={() => {
        // Trigger a refresh of reactions - this could be handled by parent
        // For now, we'll rely on WebSocket updates
      }}
      onEdit={onEdit}
      onDelete={onDelete}
      onViewThread={onViewThread}
      onThreadMuteChange={onThreadMuteChange}
      onMarkUnread={onMarkUnread}
      onRemoveLinkPreview={menuRemoveLinkPreview}
      mediaToggle={menuToggleMedia}
    />
  );

  // A thread reply also sent to the channel
  const broadcastLine = message.also_in_channel &&
    message.thread_root_id &&
    !inThreadPanel && (
      <ThreadBroadcastLine
        channelId={message.channel_id}
        messageId={message.id}
        threadRootId={message.thread_root_id}
      />
    );

  const savedMarker = isSaved && (
    <span
      className="ml-1 inline-flex items-center text-parletto-plum"
      title="Saved"
      data-testid="saved-marker"
    >
      <Bookmark className="w-3 h-3 fill-current" aria-hidden="true" />
      <span className="sr-only">Saved</span>
    </span>
  );

  return (
    <>
      {/* On touch, a long press opens the bottom sheet, so stop it from also
          starting native text selection or the iOS callout; links and
          images keep their own callout, as they don't open the sheet */}
      {/* Each message is an article named by its author and time, so a
          screen reader can step through the log one message at a time */}
      {/* Shift+Tab from the composer focuses it, ↑/↓ the others
          (useMessageRovingFocus): the ring and the hover bar show */}
      <article
        aria-label={`${authorName}, ${time}`}
        aria-describedby={textId}
        // Compact: 2px between grouped rows instead of 8px
        className={`flex px-4 ${
          compact
            ? `gap-2 ${continuation ? "pt-px" : "pt-1.5"} ${
                hasContinuation ? "pb-px" : "pb-1.5"
              }`
            : `gap-3 ${continuation ? "pt-1" : "pt-4"} ${
                hasContinuation ? "pb-1" : "pb-4"
              }`
        } group relative hover:bg-gray-100 pointer-coarse:touch-pan-y pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none] pointer-coarse:[&_a]:[-webkit-touch-callout:default] pointer-coarse:[&_img]:[-webkit-touch-callout:default] ${
          isHighlighted ? "bg-gray-100" : pin ? "bg-yellow-50" : ""
        } ${MESSAGE_ROW_FOCUS_CLASS}`}
        data-message-id={message.id}
        data-pinned={pin ? "" : undefined}
        ref={swipeToReply.rowRef}
        onClick={handleRowClick}
        {...longPressHandlers}
        {...swipeToReply.handlers}
      >
        {/* Behind the row as it slides, kept at the left edge */}
        <span
          ref={swipeToReply.iconRef}
          data-swipe-reply-icon={swipeToReply.phase}
          aria-hidden="true"
          className={`absolute left-3 inset-y-0 my-auto w-9 h-9 rounded-full flex items-center justify-center pointer-events-none ${
            swipeToReply.phase === "idle"
              ? "invisible"
              : swipeToReply.phase === "ready"
                ? "bg-parletto-plum text-off-white"
                : "bg-gray-200 text-gray-600"
          }`}
        >
          <MessageSquareReply className="w-5 h-5" />
        </span>
        {continuation ? (
          // The time, on hover or while the long-press sheet is open
          <div className="shrink-0 w-9 pt-0.5 text-right">
            <MessageTimeLink
              message={message}
              data-gutter-time
              className={`text-[0.625rem] leading-5 text-gray-500 whitespace-nowrap group-hover:opacity-100 focus-visible:opacity-100 ${
                // Not tappable while hidden on a touch screen
                showBottomSheet
                  ? "opacity-100"
                  : "opacity-0 pointer-coarse:pointer-events-none"
              }`}
            >
              {formatGutterTime(message.created_at)}
            </MessageTimeLink>
          </div>
        ) : compact ? null : (
          <div className="shrink-0" data-message-avatar>
            {app ? (
              <div
                className="w-9 h-9 rounded-md bg-gray-200 flex items-center justify-center text-gray-600"
                aria-hidden="true"
              >
                <Webhook className="w-5 h-5" />
              </div>
            ) : message.user ? (
              <UserPopover user={message.user}>
                <div className="w-9 h-9 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm overflow-hidden cursor-pointer">
                  {showPhoto ? (
                    <img
                      src={displayPhotoUrl}
                      alt={message.user?.name || "User"}
                      className="w-full h-full object-cover"
                      onError={() => setFailedPhotoUrl(displayPhotoUrl)}
                    />
                  ) : (
                    <span>
                      {message.user?.name?.charAt(0).toUpperCase() || "U"}
                    </span>
                  )}
                </div>
              </UserPopover>
            ) : (
              <div className="w-9 h-9 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-semibold text-sm overflow-hidden">
                <span>U</span>
              </div>
            )}
          </div>
        )}
        {continuation && contextMenu}
        <div className="flex-1 min-w-0">
          {pin && (
            <div
              className="flex items-center gap-1 mb-0.5 text-xs text-gray-500"
              data-testid="pinned-marker"
            >
              <Pin className="w-3 h-3 text-yellow-700" aria-hidden="true" />
              Pinned by {pin.pinned_by.name}
            </div>
          )}
          {compact && broadcastLine}
          {/* Compact: the header floats, so the text starts on its line */}
          <div className={compact ? "flow-root" : undefined}>
            {!continuation && (
              <div
                className={
                  compact
                    ? "float-left mr-2 h-6 max-w-full flex items-center gap-2"
                    : "flex items-center gap-2 mb-1"
                }
              >
                {/* On a phone a long name ends in "…" and the time stays on one
                    line, as in Slack; on a computer the name wraps */}
                {/* The name opens their profile too, as the avatar does */}
                {!app && message.user ? (
                  <UserPopover
                    user={message.user}
                    openOnClick
                    // The popover's trigger div must shrink for the name to truncate
                    className="inline-flex min-w-0 max-sm:*:min-w-0"
                  >
                    <button
                      type="button"
                      className="text-left hover:underline max-sm:max-w-full max-sm:truncate"
                      data-author-name
                    >
                      <strong className="text-gray-900 text-sm font-semibold">
                        {authorName}
                      </strong>
                    </button>
                  </UserPopover>
                ) : (
                  <strong className="text-gray-900 text-sm font-semibold max-sm:min-w-0 max-sm:truncate">
                    {authorName}
                  </strong>
                )}
                {app && (
                  <span
                    className="px-1 py-px rounded bg-gray-200 text-gray-600 text-[0.625rem] font-semibold tracking-wide"
                    data-testid="app-badge"
                  >
                    APP
                  </span>
                )}
                {/* Posted with a bot token */}
                {!app && message.user?.bot && (
                  <span
                    className="px-1 py-px rounded bg-gray-200 text-gray-600 text-[0.625rem] font-semibold tracking-wide"
                    data-testid="bot-badge"
                  >
                    BOT
                  </span>
                )}
                <span
                  className="text-gray-500 text-xs relative inline-flex items-center max-sm:shrink-0 max-sm:whitespace-nowrap"
                  data-message-time
                >
                  <MessageTimeLink message={message}>{time}</MessageTimeLink>
                  {message.edited && (
                    <EditedMarker message={message} className="ml-1" />
                  )}
                  {/* Only the user who saved it sees this */}
                  {savedMarker}
                  {contextMenu}
                </span>
              </div>
            )}
            {!compact && broadcastLine}
            <div
              id={textId}
              className="message-prose min-w-0 break-words [overflow-wrap:anywhere]"
            >
              {message.deleted ? (
                // Show deleted chip for everyone, but make it clickable for owners
                isOrganizationOwner ? (
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setShowDeletedDialog(true);
                    }}
                    className="inline-flex items-center px-3 py-1.5 bg-gray-100 text-gray-500 text-sm italic rounded hover:bg-gray-200 cursor-pointer transition-colors"
                  >
                    This message was deleted
                  </button>
                ) : (
                  <div className="inline-flex items-center px-3 py-1.5 bg-gray-100 text-gray-500 text-sm italic rounded">
                    This message was deleted
                  </div>
                )
              ) : message.poll ? (
                // The message text only repeats the question; the card shows it
                <PollCard poll={message.poll} channelId={message.channel_id} />
              ) : (
                <div
                  ref={messageContentRef}
                  className={`prose prose-sm max-w-none${
                    emojiOnly ? ` ${JUMBO_EMOJI_CLASS}` : ""
                  }`}
                  data-long-text={longText.state}
                  dangerouslySetInnerHTML={{ __html: contentHtml }}
                />
              )}
              {longText.toggle}
              {audioPlayers}
              {codeCopyButtons}
              {videoSpeeds}
              {media &&
                mediaToggleHost &&
                createPortal(
                  <MediaToggle
                    collapsed={mediaCollapsed}
                    summary={mediaSummary(media)}
                    noun={mediaNoun(media)}
                    onToggle={toggleMedia}
                  />,
                  mediaToggleHost
                )}
            </div>
          </div>
          {continuation && (message.edited || isSaved) && (
            <div className="text-xs">
              {message.edited && <EditedMarker message={message} />}
              {savedMarker}
            </div>
          )}
          {!message.deleted && !!message.buttons?.length && (
            <MessageButtons
              messageId={message.id}
              channelId={message.channel_id}
              buttons={message.buttons}
              choices={message.button_choices ?? NO_CHOICES}
              currentUserId={contextUser?.id}
            />
          )}
          {!message.deleted && message.forwarded && (
            <ForwardedMessageCard forwarded={message.forwarded} />
          )}
          {/* Without images or video, the chevron is the preview's own; hidden,
              the preview is its domain on one line */}
          {previewUrl && (mediaCollapsed || !media) && (
            <MediaToggle
              collapsed={mediaCollapsed}
              summary={previewDomain(previewUrl)}
              noun="preview"
              onToggle={toggleMedia}
            />
          )}
          {!mediaCollapsed && showLinkPreview && message.link_preview && (
            <LinkPreviewCard
              preview={message.link_preview}
              onRemove={canRemoveLinkPreview ? removeLinkPreview : undefined}
            />
          )}
          {!mediaCollapsed && messageUnfurlUrl && (
            <MessageUnfurlCard
              url={messageUnfurlUrl}
              onRemove={canRemoveLinkPreview ? removeLinkPreview : undefined}
            />
          )}
          {message.deleted && isOrganizationOwner && (
            <DeletedMessageDialog
              isOpen={showDeletedDialog}
              onClose={() => setShowDeletedDialog(false)}
              messageId={message.id}
              channelId={message.channel_id}
            />
          )}
          {/* Empty, it would only space out a group (and in Compact, any row) */}
          {((!hasContinuation && !compact) ||
            (hasThread && !inThreadPanel) ||
            !!message.reactions?.length) && (
            <div
              className={`${
                compact ? "mt-1" : "mt-2"
              } flex items-center gap-2 flex-wrap`}
            >
              {hasThread && !inThreadPanel && (
                <button
                  data-thread-replies
                  className="text-parletto-plum hover:text-parletto-plum/90 text-xs font-medium inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-left min-h-11 md:min-h-0 cursor-pointer"
                  onClick={() => onViewThread?.(message.id)}
                >
                  {/* Who is talking in the thread, as in Slack; the
                      bubble only when the server sent no faces */}
                  {message.repliers?.length ? (
                    <span data-thread-repliers className="flex -space-x-1">
                      {message.repliers.map((replier) => (
                        <UserAvatar
                          key={replier.id}
                          name={replier.name}
                          photoUrl={replier.photo_url}
                          size="xs"
                          className="ring-2 ring-white"
                        />
                      ))}
                    </span>
                  ) : (
                    <svg
                      className="w-3.5 h-3.5"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                      />
                    </svg>
                  )}
                  <span className={threadUnread > 0 ? "font-bold" : undefined}>
                    {message.reply_count}{" "}
                    {message.reply_count === 1 ? "reply" : "replies"}
                  </span>
                  {threadUnread > 0 && (
                    <span
                      data-thread-new
                      className="inline-flex items-center justify-center text-[0.6875rem] leading-none px-1.5 py-1 rounded-full bg-parletto-plum text-off-white font-semibold"
                    >
                      {threadUnread} new
                    </span>
                  )}
                  {message.last_reply_at && (
                    <span className="text-gray-500 font-normal">
                      Last reply {formatRelativeTime(message.last_reply_at)}
                    </span>
                  )}
                </button>
              )}
              {message.reactions && message.reactions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {message.reactions.map((reaction) => (
                    <ReactionPill
                      key={reaction.emoji}
                      emoji={reaction.emoji}
                      users={reaction.users}
                      reacted={
                        !!currentUserId &&
                        reaction.users.some((u) => u.id === currentUserId)
                      }
                      disabled={readOnly}
                      onToggle={() => onReact?.(message.id, reaction.emoji)}
                      onShowUsers={() => setReactionUsersEmoji(reaction.emoji)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </article>

      <ReactionUsersSheet
        channelId={message.channel_id}
        messageId={message.id}
        emoji={reactionUsersEmoji}
        users={reactionUsers}
        currentUserId={currentUserId}
        onClose={closeReactionUsers}
      />

      {/* Mobile bottom sheet */}
      {!readOnly && (
        <MessageBottomSheet
          message={message}
          currentUserId={currentUserId}
          inThreadPanel={inThreadPanel}
          threadParticipationMuted={threadMuted}
          isOpen={showBottomSheet}
          onClose={() => setShowBottomSheet(false)}
          onReactionUpdate={() => {
            // Trigger a refresh of reactions - this could be handled by parent
            // For now, we'll rely on WebSocket updates
          }}
          onEdit={onEdit}
          onDelete={onDelete}
          onViewThread={onViewThread}
          onThreadMuteChange={onThreadMuteChange}
          onMarkUnread={onMarkUnread}
          onRemoveLinkPreview={menuRemoveLinkPreview}
          mediaToggle={menuToggleMedia}
        />
      )}
    </>
  );
};
