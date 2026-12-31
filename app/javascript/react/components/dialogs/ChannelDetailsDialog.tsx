import React, { useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AtSign,
  Bell,
  BellOff,
  Check,
  ChevronRight,
  Files,
  Hash,
  Link as LinkIcon,
  Lock,
  LogOut,
  Megaphone,
  Pencil,
  Search,
  Star,
  Trash2,
  UserPlus,
  XCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../ui/dialog";
import { ChannelMembersList } from "./ChannelMembersDialog";
import { PinnedMessagesList } from "./PinnedMessagesDialog";
import { ChannelBookmarksSection } from "./ChannelBookmarksSection";
import { SharedFileRow } from "../files/SharedFileRow";
import {
  formatDMRecipients,
  NOTIFICATION_LEVEL_OPTIONS,
  NOTIFICATION_SHEET_LEVELS,
} from "../layout/channelHeaderParts";
import { formatCreatedOn } from "../messages/ChannelIntro";
import { filesService } from "../../lib/services/files";
import { copyToClipboard } from "../../lib/utils/clipboard";
import type {
  ChannelBookmark,
  ChannelWithMembership,
  NotificationLevel,
} from "../../types";

export type ChannelDetailsTab = "about" | "members" | "pinned" | "files";

// The open dialog, which Mod+Shift+I and Mod+. still reach
export const CHANNEL_DETAILS_SELECTOR = '[data-testid="channel-details"]';

const TAB_LABELS: Record<ChannelDetailsTab, string> = {
  about: "About",
  members: "Members",
  pinned: "Pinned",
  files: "Files",
};

const tabId = (tab: ChannelDetailsTab) => `channel-details-tab-${tab}`;
const panelId = (tab: ChannelDetailsTab) => `channel-details-panel-${tab}`;

export const channelUrl = (channel: { id: number; organization_id: number }) =>
  `${window.location.origin}/organizations/${channel.organization_id}/channels/${channel.id}`;

interface ChannelDetailsDialogProps {
  channel: ChannelWithMembership;
  // The tab shown, null while closed
  tab: ChannelDetailsTab | null;
  onTabChange: (tab: ChannelDetailsTab) => void;
  onClose: () => void;
  // A public channel the user hasn't joined: no Members or Files tab, which
  // the API only serves to members
  previewing?: boolean;
  // Each left out where the user may not do it. The ones that open another
  // dialog, or leave the channel, close this one first.
  onEditTopic?: () => void;
  onToggleStar?: () => void;
  isStarred?: boolean;
  notificationLevel?: NotificationLevel;
  onSetNotificationLevel?: (level: NotificationLevel) => void;
  onRename?: () => void;
  // The Bookmarks section's Add and each bookmark's Edit (and with it
  // Remove and Move)
  onAddBookmark?: () => void;
  onEditBookmark?: (bookmark: ChannelBookmark) => void;
  onToggleOnlyOwnersCanPost?: () => void;
  // "Show when people join or leave": owners and the channel's creator
  onToggleJoinLeaveMessages?: () => void;
  // "Change to a private channel": owners, public channels only. Opens
  // the confirm dialog.
  onMakePrivate?: () => void;
  // A group DM's "Convert to a private channel": anyone in it but a guest,
  // three or more people. Opens the name dialog.
  onConvertToChannel?: () => void;
  onLeave?: () => void;
  // A DM's "Close conversation": off the sidebar until a message comes
  onCloseConversation?: () => void;
  onDelete?: () => void;
  onAddPeople?: () => void;
  // Opens the sidebar message search with in:<channel> filled in; a
  // computer's only, as a phone has the header's Search
  onSearchInChannel?: () => void;
  canRemoveMembers?: boolean;
  // "Make channel manager" and "Remove as channel manager" in the Members
  // tab, and "Managed by"'s Edit (PCORE-980)
  canEditManagers?: boolean;
}

const actionClass =
  "w-full text-left px-4 py-2 min-h-11 md:min-h-0 text-sm text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-2 cursor-pointer";

const ChannelFilesTab: React.FC<{
  channel: ChannelWithMembership;
  onOpenMessage: () => void;
}> = ({ channel, onOpenMessage }) => {
  const filters = { channelId: channel.id };
  const {
    data,
    isLoading,
    isError,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["files", channel.organization_id, filters],
    queryFn: ({ pageParam }) => filesService.list(filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.has_more ? (lastPage.next_before ?? undefined) : undefined,
  });
  const files = (data?.pages ?? []).flatMap((page) => page.files);

  if (isLoading) {
    return <p className="p-4 text-sm text-gray-500">Loading files…</p>;
  }
  if (isError) {
    return <p className="p-4 text-sm text-gray-600">Files could not be loaded.</p>;
  }
  if (files.length === 0) {
    return (
      <div className="p-8 text-center">
        <Files className="w-10 h-10 mx-auto mb-3 text-gray-300" aria-hidden="true" />
        <p className="text-sm text-gray-600">
          No files yet. Files shared here show up in this list.
        </p>
      </div>
    );
  }
  return (
    <>
      <ul aria-label="Files">
        {files.map((file) => (
          <SharedFileRow
            key={file.id}
            file={file}
            organizationId={channel.organization_id}
            channelKnown
            onOpenMessage={onOpenMessage}
          />
        ))}
      </ul>
      {hasNextPage && (
        <div className="p-4 text-center">
          <button
            type="button"
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
            className="min-h-11 md:min-h-0 rounded px-3 py-1.5 text-sm font-medium text-parletto-plum hover:bg-gray-100 cursor-pointer disabled:opacity-50"
          >
            {isFetchingNextPage ? "Loading..." : "Load more files"}
          </button>
        </div>
      )}
    </>
  );
};

const levelOption = (level: NotificationLevel) =>
  NOTIFICATION_LEVEL_OPTIONS.find((option) => option.level === level) ??
  NOTIFICATION_LEVEL_OPTIONS[0];

/**
 * Slack's channel notifications: one "Notifications" row showing the level,
 * which opens a sheet with All / Mentions / Nothing, and a separate Mute
 * switch. Both are the one per-channel level, so muting sets "muted",
 * unmuting "all", and the level can't be chosen while muted (it notifies
 * of mentions then).
 */
const ChannelNotificationSettings: React.FC<{
  isDM: boolean;
  notificationLevel: NotificationLevel;
  onSetNotificationLevel: (level: NotificationLevel) => void;
}> = ({ isDM, notificationLevel, onSetNotificationLevel }) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const muted = notificationLevel === "muted";
  const shownLevel = muted ? "mentions" : notificationLevel;
  const muteLabel = isDM ? "Mute conversation" : "Mute channel";

  return (
    <div className="py-1">
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={muted}
        onClick={() => setSheetOpen(true)}
        className={`${actionClass} disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent`}
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        <span className="flex-1">Notifications</span>
        <span
          data-testid="channel-details-notification-level"
          className="text-gray-500"
        >
          {levelOption(shownLevel).label}
        </span>
        <ChevronRight className="w-4 h-4 text-gray-400" aria-hidden="true" />
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={muted}
        aria-describedby="channel-details-mute-hint"
        onClick={() => onSetNotificationLevel(muted ? "all" : "muted")}
        className={actionClass}
      >
        <BellOff className="w-4 h-4" aria-hidden="true" />
        <span className="flex-1">
          {muteLabel}
          <span
            id="channel-details-mute-hint"
            className="block text-xs text-gray-500"
          >
            {levelOption("muted").description}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={`relative inline-flex h-6 w-10 shrink-0 rounded-full transition-colors ${
            muted ? "bg-parletto-plum" : "bg-gray-300"
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
              muted ? "translate-x-[18px]" : "translate-x-0.5"
            }`}
          />
        </span>
      </button>

      <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
        <DialogContent
          data-testid="notification-level-sheet"
          // A bottom sheet on a phone, a small card on a computer
          className="top-auto bottom-0 left-0 translate-x-0 translate-y-0 max-w-none rounded-t-2xl p-0 pb-safe gap-0 border-none data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-left-0 data-[state=closed]:slide-out-to-left-0 data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100 md:top-[50%] md:bottom-auto md:left-[50%] md:translate-x-[-50%] md:translate-y-[-50%] md:max-w-sm md:rounded-lg md:border md:pb-0"
        >
          <div className="px-4 pt-4 pb-2 pr-12">
            <DialogTitle className="text-base font-semibold text-parletto-plum">
              Notifications
            </DialogTitle>
            <DialogDescription className="text-xs text-gray-500">
              What notifies you about new messages here
            </DialogDescription>
          </div>
          <div role="radiogroup" aria-label="Notifications" className="pb-2">
            {NOTIFICATION_SHEET_LEVELS.map((level) => {
              const { label, description, icon } = levelOption(level);
              const selected = notificationLevel === level;
              return (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    if (!selected) onSetNotificationLevel(level);
                    setSheetOpen(false);
                  }}
                  className={`${actionClass} min-h-14 md:min-h-11`}
                >
                  {icon}
                  <span className="flex-1">
                    {label}
                    <span className="block text-xs text-gray-500">
                      {description}
                    </span>
                  </span>
                  {selected && (
                    <Check className="w-4 h-4 text-parletto-plum" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

/**
 * A channel's or DM's details, like Slack's: About, Members, Pinned and
 * Files tabs. Opened from its name in the header; full screen on a phone,
 * where the header has room for little else, a panel on a computer.
 */
export const ChannelDetailsDialog: React.FC<ChannelDetailsDialogProps> = ({
  channel,
  tab,
  onTabChange,
  onClose,
  previewing = false,
  onEditTopic,
  onToggleStar,
  isStarred = false,
  notificationLevel = "all",
  onSetNotificationLevel,
  onRename,
  onAddBookmark,
  onEditBookmark,
  onToggleOnlyOwnersCanPost,
  onToggleJoinLeaveMessages,
  onMakePrivate,
  onConvertToChannel,
  onLeave,
  onCloseConversation,
  onDelete,
  onAddPeople,
  onSearchInChannel,
  canRemoveMembers = false,
  canEditManagers = false,
}) => {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Run once it has closed, for what focuses something outside it (the
  // search box): the focus trap holds focus while it is open, and gives it
  // back to the name as it closes
  const afterClose = useRef<(() => void) | null>(null);
  const isDM = channel.kind === "direct_message";
  const isPrivate = channel.kind === "private_channel";
  const tabs: ChannelDetailsTab[] = previewing
    ? ["about", "pinned"]
    : ["about", "members", "pinned", "files"];
  const shown = tab && tabs.includes(tab) ? tab : "about";
  const title = isDM
    ? channel.members
      ? formatDMRecipients(channel.members, channel.self_dm)
      : "Direct message"
    : channel.name;
  const TitleIcon = isDM ? AtSign : isPrivate ? Lock : Hash;
  const topic = channel.description?.trim() ?? "";
  const memberCount = channel.member_count;

  // Closes this dialog, then does what would open another one
  const closeThen = (action?: () => void) =>
    action &&
    (() => {
      onClose();
      action();
    });

  const onTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    const last = tabs.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last ? 0 : index + 1
        : event.key === "ArrowLeft"
          ? index === 0 ? last : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    onTabChange(tabs[next]);
    tabRefs.current[next]?.focus();
  };

  const copyLink = async () => {
    try {
      await copyToClipboard(channelUrl(channel));
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link");
    }
  };

  const summary = (text: string) => (
    <p className="text-sm text-gray-500">{text}</p>
  );

  const about = (
    <div className="divide-y divide-gray-100">
      <dl className="px-4 py-3 space-y-3 text-sm">
        {!isDM && (
          <div>
            <dt className="flex items-center justify-between font-medium text-gray-900">
              Topic
              {onEditTopic && (
                <button
                  type="button"
                  onClick={closeThen(onEditTopic)}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 min-h-11 md:min-h-0 text-sm font-normal text-parletto-plum hover:bg-gray-50 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  {topic ? "Edit topic" : "Set a topic"}
                </button>
              )}
            </dt>
            <dd
              data-testid="channel-details-topic"
              className={`mt-0.5 whitespace-pre-wrap break-words ${topic ? "text-gray-700" : "text-gray-400"}`}
            >
              {topic || "No topic yet"}
            </dd>
          </div>
        )}
        <div>
          <dt className="font-medium text-gray-900">Created</dt>
          <dd className="mt-0.5 text-gray-700">
            {channel.created_by
              ? `By ${channel.created_by.name} on ${formatCreatedOn(channel.created_at)}`
              : `On ${formatCreatedOn(channel.created_at)}`}
          </dd>
        </div>
        {!isDM && channel.managers && (
          <div>
            <dt className="flex items-center justify-between font-medium text-gray-900">
              Managed by
              {canEditManagers && tabs.includes("members") && (
                <button
                  type="button"
                  onClick={() => onTabChange("members")}
                  aria-label="Edit channel managers"
                  className="inline-flex items-center gap-1 rounded px-2 py-1 min-h-11 md:min-h-0 text-sm font-normal text-parletto-plum hover:bg-gray-50 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  Edit
                </button>
              )}
            </dt>
            <dd
              data-testid="channel-details-managers"
              className={`mt-0.5 break-words ${channel.managers.length ? "text-gray-700" : "text-gray-400"}`}
            >
              {channel.managers.length
                ? channel.managers.map((manager) => manager.name).join(", ")
                : "No channel managers"}
            </dd>
          </div>
        )}
        {memberCount !== undefined && (
          <div>
            <dt className="font-medium text-gray-900">Members</dt>
            <dd className="mt-0.5 text-gray-700">
              {tabs.includes("members") ? (
                <button
                  type="button"
                  onClick={() => onTabChange("members")}
                  className="inline-flex items-center min-h-11 md:min-h-0 text-parletto-plum hover:underline cursor-pointer"
                >
                  {memberCount} {memberCount === 1 ? "member" : "members"}
                </button>
              ) : (
                `${memberCount} ${memberCount === 1 ? "member" : "members"}`
              )}
            </dd>
          </div>
        )}
        <div>
          <dt className="font-medium text-gray-900">
            {isDM ? "Conversation ID" : "Channel ID"}
          </dt>
          <dd className="mt-0.5 flex items-center gap-2 text-gray-700">
            <span data-testid="channel-details-id">{channel.id}</span>
            <button
              type="button"
              onClick={copyLink}
              className="inline-flex items-center gap-1 rounded px-2 py-1 min-h-11 md:min-h-0 text-parletto-plum hover:bg-gray-50 cursor-pointer"
            >
              <LinkIcon className="w-3.5 h-3.5" aria-hidden="true" />
              Copy link
            </button>
          </dd>
        </div>
      </dl>

      <ChannelBookmarksSection
        channelId={channel.id}
        onAdd={closeThen(onAddBookmark)}
        onEdit={
          onEditBookmark &&
          ((bookmark) => {
            onClose();
            onEditBookmark(bookmark);
          })
        }
      />

      <div className="py-1">
        {onToggleStar && (
          <button
            type="button"
            onClick={onToggleStar}
            aria-pressed={isStarred}
            className={actionClass}
          >
            <Star
              className={`w-4 h-4 ${isStarred ? "fill-current text-parletto-plum" : ""}`}
              aria-hidden="true"
            />
            {isStarred ? "Starred" : "Star"}
          </button>
        )}
        {onSearchInChannel && (
          <button
            type="button"
            onClick={() => {
              afterClose.current = onSearchInChannel;
              onClose();
            }}
            className={`${actionClass} max-md:hidden`}
          >
            <Search className="w-4 h-4" aria-hidden="true" />
            Search in this channel
          </button>
        )}
        {!isDM && onRename && (
          <button type="button" onClick={closeThen(onRename)} className={actionClass}>
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Rename channel
          </button>
        )}
        {!isDM && onToggleOnlyOwnersCanPost && (
          <button
            type="button"
            role="switch"
            aria-checked={!!channel.only_owners_can_post}
            onClick={onToggleOnlyOwnersCanPost}
            className={actionClass}
          >
            <Megaphone className="w-4 h-4" aria-hidden="true" />
            <span className="flex-1">Only owners can post</span>
            {channel.only_owners_can_post && (
              <Check className="w-4 h-4 text-parletto-plum" aria-hidden="true" />
            )}
          </button>
        )}
        {!isDM && onToggleJoinLeaveMessages && (
          <button
            type="button"
            role="switch"
            aria-checked={channel.join_leave_messages_enabled !== false}
            onClick={onToggleJoinLeaveMessages}
            className={actionClass}
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span className="flex-1">Show when people join or leave</span>
            {channel.join_leave_messages_enabled !== false && (
              <Check className="w-4 h-4 text-parletto-plum" aria-hidden="true" />
            )}
          </button>
        )}
        {!isDM && !isPrivate && onMakePrivate && (
          <button type="button" onClick={closeThen(onMakePrivate)} className={actionClass}>
            <Lock className="w-4 h-4" aria-hidden="true" />
            Change to a private channel
          </button>
        )}
        {isDM && onConvertToChannel && (
          <button type="button" onClick={closeThen(onConvertToChannel)} className={actionClass}>
            <Lock className="w-4 h-4" aria-hidden="true" />
            Convert to a private channel
          </button>
        )}
      </div>

      {onSetNotificationLevel && (
        <ChannelNotificationSettings
          isDM={isDM}
          notificationLevel={notificationLevel}
          onSetNotificationLevel={onSetNotificationLevel}
        />
      )}

      {((!isDM && onLeave) || (isDM && onCloseConversation) || onDelete) && (
        <div className="py-1">
          {!isDM && onLeave && (
            <button type="button" onClick={closeThen(onLeave)} className={actionClass}>
              <LogOut className="w-4 h-4" aria-hidden="true" />
              Leave channel
            </button>
          )}
          {isDM && onCloseConversation && (
            <button type="button" onClick={closeThen(onCloseConversation)} className={actionClass}>
              <XCircle className="w-4 h-4" aria-hidden="true" />
              Close conversation
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={closeThen(onDelete)}
              className={`${actionClass} text-error hover:bg-error/10`}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Delete channel
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <Dialog open={tab !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-testid="channel-details"
        onCloseAutoFocus={(event) => {
          const action = afterClose.current;
          afterClose.current = null;
          if (action) {
            event.preventDefault();
            action();
          }
        }}
        // Full screen on a phone, inside the notch and home indicator
        className="inset-0 translate-x-0 translate-y-0 w-full h-full max-w-none p-safe gap-0 flex flex-col border-none sm:rounded-none md:left-[50%] md:top-[50%] md:translate-x-[-50%] md:translate-y-[-50%] md:h-[min(85vh,680px)] md:max-w-lg md:p-0 md:border md:rounded-lg overflow-hidden"
      >
        <div className="px-4 pt-4 pb-2 pr-12 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-parletto-plum min-w-0">
            <TitleIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{title}</span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            {isDM ? "Conversation details" : "Channel details"}
          </DialogDescription>
        </div>
        <div
          role="tablist"
          aria-label={isDM ? "Conversation details" : "Channel details"}
          className="flex items-center gap-1 px-2 border-b border-gray-200 shrink-0"
        >
          {tabs.map((each, index) => {
            const selected = shown === each;
            return (
              <button
                key={each}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                type="button"
                role="tab"
                id={tabId(each)}
                aria-selected={selected}
                aria-controls={panelId(each)}
                tabIndex={selected ? 0 : -1}
                onClick={() => onTabChange(each)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
                className={`px-3 min-h-11 md:min-h-9 text-sm border-b-2 -mb-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-parletto-plum rounded-t cursor-pointer ${
                  selected
                    ? "border-parletto-plum text-parletto-plum font-medium"
                    : "border-transparent text-gray-600 hover:text-gray-900"
                }`}
              >
                {TAB_LABELS[each]}
              </button>
            );
          })}
        </div>
        <div
          role="tabpanel"
          id={panelId(shown)}
          aria-labelledby={tabId(shown)}
          tabIndex={0}
          className="flex-1 min-h-0 overflow-y-auto focus-visible:outline-none"
        >
          {shown === "about" && about}
          {shown === "members" && (
            <div className="p-4 space-y-3">
              <ChannelMembersList
                active
                embedded
                channelId={channel.id}
                channelName={channel.name}
                onAddPeople={closeThen(onAddPeople)}
                canRemoveMembers={canRemoveMembers}
                canEditManagers={canEditManagers}
                managers={channel.managers}
                renderSummary={summary}
              />
            </div>
          )}
          {shown === "pinned" && (
            <div className="p-4 space-y-3">
              <PinnedMessagesList onOpen={onClose} renderSummary={summary} embedded />
            </div>
          )}
          {shown === "files" && (
            <ChannelFilesTab channel={channel} onOpenMessage={onClose} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
