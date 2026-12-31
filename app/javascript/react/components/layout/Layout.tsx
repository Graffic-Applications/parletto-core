import React, { ReactNode, useState, useEffect, useCallback } from "react";
import { useLocation, useNavigate, useParams, Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { OrganizationsSidebar } from "./OrganizationsSidebar";
import { ConnectionAnnouncer } from "./ConnectionBar";
import { PhoneTabBar, type PhoneTab } from "./PhoneTabBar";
import { PULL_TO_REFRESH_QUERY } from "../ui/PullToRefresh";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import {
  useModalOpen,
  useTextEntryFocused,
} from "../../lib/hooks/useModalOpen";
import { SidebarLayout, SidebarConfig, SidebarSection } from "./SidebarLayout";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useChannels, useDirectMessages } from "../../lib/hooks/useChannels";
import { useNotifications } from "../../contexts/NotificationsContext";
import { useUnreadIndicator } from "../../lib/hooks/useUnreadIndicator";
import {
  useQuickSwitcherShortcut,
  useQuickSwitcherShortcutHint,
} from "../../lib/hooks/useQuickSwitcherShortcut";
import { useMarkAllRead } from "../../lib/hooks/useMarkAllRead";
import { useMarkChannelReadShortcut } from "../../lib/hooks/useMarkChannelReadShortcut";
import { useManualAway } from "../../lib/hooks/useManualAway";
import {
  useSidebarStepShortcut,
  useSidebarUnreadStepShortcut,
  stopsOnUnread,
} from "../../lib/hooks/useSidebarStepShortcut";
import { useNavigationShortcuts } from "../../lib/hooks/useNavigationShortcuts";
import { useFocusSectionShortcut } from "../../lib/hooks/useFocusSectionShortcut";
import { searchInConversationQuery } from "../../lib/utils/messageSearchFilters";
import { useStarChannel } from "../../lib/hooks/useStarChannel";
import {
  useCloseConversation,
  useSetChannelNotificationLevel,
} from "../../lib/hooks/useChannelMembershipMutations";
import { useSidebarSections } from "../../lib/hooks/useSidebarSections";
import { useActivitySectionCollapsed } from "../../lib/hooks/useActivitySectionCollapsed";
import {
  useSidebarPreferences,
  type SidebarSortSection,
} from "../../lib/hooks/useSidebarPreferences";
import { useSidebarActivity } from "../../lib/hooks/useSidebarActivity";
import type { SidebarRowMenuItem } from "./SidebarRowMenu";
import {
  keptByUnreadsOnly,
  sortSidebarRows,
  type SidebarSort,
} from "../../lib/utils/sidebarFilters";
import { SidebarMenuButton } from "./SidebarRowMenu";
import { ChannelActionsSheet } from "./ChannelActionsSheet";
import {
  MoveToSectionDialog,
  SectionNameDialog,
} from "./SidebarSectionDialogs";
import { useDrafts } from "../../lib/hooks/useDrafts";
import { useFailedPendingChannelIds } from "../../lib/pendingMessages";
import { useDraftSync } from "../../lib/hooks/useDraftSync";
import { useThreadsUnread } from "../../lib/hooks/useThreadsUnread";
import { ConfirmDialog, LoadingSpinner } from "../ui";
import { MessageSearch } from "../search/MessageSearch";
import { NotificationsPrompt } from "./NotificationsPrompt";
import { refreshScreen } from "./ForegroundRefresher";
import {
  SavedMessagesProvider,
  useSavedMessages,
} from "../../contexts/SavedMessagesContext";
import { MessageRemindersProvider } from "../../contexts/MessageRemindersContext";
import { PresenceProvider, usePresence } from "../../contexts/PresenceContext";
import { CustomEmojiProvider } from "../../contexts/CustomEmojiContext";
import { BlockedUsersProvider } from "../../contexts/BlockedUsersContext";
import { ContentReportNotifier } from "./ContentReportNotifier";
import { OnlineDot } from "../ui/OnlineDot";
import { StatusEmoji } from "../ui/StatusEmoji";
import {
  ArrowDown,
  ArrowUp,
  AtSign,
  Bell,
  BellOff,
  Bookmark,
  CheckCheck,
  Ellipsis,
  Files,
  FolderInput,
  FolderMinus,
  FolderPlus,
  Hash,
  House,
  Inbox,
  Layers,
  ListFilter,
  Lock,
  MessagesSquare,
  Pencil,
  Plus,
  Search,
  Star,
  StarOff,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { Channel, CustomSidebarSection } from "../../types";

interface LayoutProps {
  children: ReactNode;
}

// The sidebar's accessible name, which Alt+Up/Down finds its rows by
const SIDEBAR_NAV_LABEL = "Channels and direct messages";

// The saved messages belong to the organization's pages: the sidebar counts
// them and every message's menu can save one. So does presence:
// the sidebar, members dialog and user popovers show who is online.
// And reminders: set from a message's menu, listed on the Saved page and shown
// as a toast when due, on any of its pages. And custom emoji,
// shown in every message and offered in every emoji picker. And the people
// the user blocked, whose messages show collapsed; owners also hear of new
// reports on any of its pages.
export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const { currentOrganization } = useOrganization();

  if (!currentOrganization) return <LayoutContent>{children}</LayoutContent>;

  return (
    <SavedMessagesProvider organizationId={currentOrganization.id}>
      <MessageRemindersProvider organizationId={currentOrganization.id}>
        <PresenceProvider organizationId={currentOrganization.id}>
          <CustomEmojiProvider organizationId={currentOrganization.id}>
            <BlockedUsersProvider>
              <ContentReportNotifier organizationId={currentOrganization.id} />
              <LayoutContent>{children}</LayoutContent>
            </BlockedUsersProvider>
          </CustomEmojiProvider>
        </PresenceProvider>
      </MessageRemindersProvider>
    </SavedMessagesProvider>
  );
};

const LayoutContent: React.FC<LayoutProps> = ({ children }) => {
  const { user } = useAuth();
  const { currentOrganization, loading } = useOrganization();
  const savedMessages = useSavedMessages();
  const savedCount = savedMessages?.count ?? 0;
  // Unsent composer drafts on this device, kept in step with the user's
  // other devices
  useDraftSync(user?.id, currentOrganization?.id);
  const drafts = useDrafts(user?.id, currentOrganization?.id);
  // A message that wasn't sent shows the same pencil (PCORE-882)
  const failedPendingChannelIds = useFailedPendingChannelIds();
  const channelDraftIds = new Set([
    ...drafts
      .filter((draft) => draft.scope === "channel")
      .map((draft) => draft.id),
    ...failedPendingChannelIds,
  ]);
  const location = useLocation();
  const navigate = useNavigate();
  const { organizationId } = useParams<{ organizationId: string }>();
  const [isDesktop, setIsDesktop] = useState(false);
  const { data: channels = [], isLoading: channelsLoading } = useChannels();
  const { data: loadedDirectMessages = [], isLoading: dmsLoading } =
    useDirectMessages();
  const {
    unreadCounts,
    organizationCounts,
    mentionCounts = {},
    markAsRead,
    releaseUnreadHold,
  } = useNotifications();
  const { isOnline, statusFor } = usePresence();
  const totalUnread = Object.values(organizationCounts).reduce(
    (sum, count) => sum + count,
    0
  );
  useUnreadIndicator(totalUnread);
  // "Unreads only" and each section's order, remembered on this device as
  // in Slack's sidebar Filter and Sort
  const sidebarPreferences = useSidebarPreferences(
    user?.id,
    currentOrganization?.id
  );
  const { unreadsOnly, sortOf } = sidebarPreferences;
  // When each row last had a message, a live one moving it to the top
  const activity = useSidebarActivity(
    [...channels, ...loadedDirectMessages],
    unreadCounts
  );
  // Direct messages by recent activity by default
  const directMessages = sortSidebarRows(
    loadedDirectMessages,
    sortOf("direct-messages"),
    activity
  );
  // A section's rows by recent activity when chosen; alphabetically they
  // keep the server's A–Z order, channels before DMs (PCORE-872)
  const ordered = (rows: Channel[], section: SidebarSortSection) =>
    sortOf(section) === "recent" ? sortSidebarRows(rows, "recent", activity) : rows;
  // The "Sort" group of a section's header menu, as in Slack
  const sortMenuItems = (section: SidebarSortSection): SidebarRowMenuItem[] =>
    (
      [
        ["alphabetical", "Alphabetically"],
        ["recent", "By recent activity"],
      ] as [SidebarSort, string][]
    ).map(([sort, label]) => ({
      label,
      group: "Sort",
      checked: sortOf(section) === sort,
      onSelect: () => sidebarPreferences.setSort(section, sort),
    }));

  // Match both legacy and new URL patterns
  const currentChannelId =
    location.pathname.match(/\/channels\/(\d+)/)?.[1] ||
    location.pathname.match(/\/organizations\/\d+\/channels\/(\d+)/)?.[2];

  const homePath = `/organizations/${organizationId}/home`;
  const isHome = location.pathname.endsWith("/home");
  const mentionsPath = organizationId
    ? `/organizations/${organizationId}/mentions`
    : "/mentions";
  // There is no legacy /saved route
  const savedPath = `/organizations/${organizationId ?? currentOrganization?.id}/saved`;
  const draftsPath = `/organizations/${organizationId ?? currentOrganization?.id}/drafts`;
  const unreadsPath = `/organizations/${organizationId ?? currentOrganization?.id}/unreads`;
  // Unread channels and DMs one card at a time
  const catchUpPath = `/organizations/${organizationId ?? currentOrganization?.id}/catch-up`;
  // The badge of every unmuted channel and DM here
  const organizationUnread = currentOrganization
    ? organizationCounts[currentOrganization.id] || 0
    : 0;
  const threadsPath = `/organizations/${organizationId ?? currentOrganization?.id}/threads`;
  // Threads the user is in with replies they haven't seen, and how many of
  // those replies mention them
  const threadsUnread = useThreadsUnread(currentOrganization?.id);
  // Activity folds like a custom section, remembered on this device
  const activitySection = useActivitySectionCollapsed(
    user?.id,
    currentOrganization?.id
  );
  // Everyone in the organization
  const peoplePath = `/organizations/${organizationId ?? currentOrganization?.id}/people`;
  // Files shared in the user's channels and DMs
  const filesPath = `/organizations/${organizationId ?? currentOrganization?.id}/files`;
  const channelsNewPath = organizationId
    ? `/organizations/${organizationId}/channels/new`
    : "/channels/new";
  const dmsNewPath = organizationId
    ? `/organizations/${organizationId}/dms/new`
    : "/dms/new";
  // Ctrl/Cmd+K opens the same page as the magnifier below
  useQuickSwitcherShortcut(channelsNewPath);
  const shortcut = useQuickSwitcherShortcutHint();
  const switcherLabel = `Search channels and direct messages (${shortcut.label})`;
  // Alt+Up/Down opens the sidebar row above or below the open one
  useSidebarStepShortcut(SIDEBAR_NAV_LABEL);
  // F6 / Shift+F6 move focus between the sidebar, the messages, the
  // composer and the thread, as in Slack
  useFocusSectionShortcut(SIDEBAR_NAV_LABEL);
  const queryClient = useQueryClient();
  // Mod+Shift+A/T/M/S/D/K open the sidebar's pages, L the channel browser
  // and Y "Set a status", E People, Mod+, Preferences, Mod+N New message,
  // and Cmd+[ ] or Alt+Left/Right go back and forward, as in Slack. Mod+G
  // opens the search, and Mod+F starts it with the open conversation's in:
  // filter, as its header's search does: from
  // the channel's own JSON (a DM's members), else its sidebar entry
  useNavigationShortcuts(
    {
      unreads: unreadsPath,
      threads: threadsPath,
      mentions: mentionsPath,
      saved: savedPath,
      drafts: draftsPath,
      directMessage: dmsNewPath,
      browseChannels: channelsNewPath,
      people: peoplePath,
    },
    () => {
      if (!currentChannelId) return null;
      const id = Number(currentChannelId);
      const channel =
        queryClient.getQueryData<{ channel: Channel }>(["channel", id])?.channel ??
        [...channels, ...loadedDirectMessages].find((row) => row.id === id);
      return channel ? searchInConversationQuery(channel) : "";
    }
  );
  // Shift+Esc or the organization menu clears every badge here
  // Set yourself as away / active, the same as /away and /active
  const manualAway = useManualAway();
  const markAllRead = useMarkAllRead(currentOrganization?.id, [
    ...channels.map((channel) => channel.id),
    ...directMessages.map((channel) => channel.id),
  ]);
  // Esc marks the open channel or DM read, as its row's "Mark as read"
  const openChannelId = currentChannelId ? Number(currentChannelId) : undefined;
  useMarkChannelReadShortcut(
    openChannelId,
    openChannelId !== undefined && (unreadCounts[openChannelId] || 0) > 0,
    (channelId) => {
      releaseUnreadHold(channelId);
      markAsRead(channelId);
    }
  );

  const starChannel = useStarChannel();
  // "Close conversation" on a DM: the open one goes home, as Leave does
  const closeConversation = useCloseConversation({
    onClosed: (channelId) => {
      if (currentChannelId === String(channelId)) {
        navigate(`/organizations/${organizationId ?? currentOrganization?.id}`);
      }
    },
  });
  // Mute and Unmute in a row's menu
  const setNotificationLevel = useSetChannelNotificationLevel();
  // The user's own sections and the dialogs that manage them
  const sidebarSections = useSidebarSections();
  const { sections: customSections } = sidebarSections;
  const [movingChannel, setMovingChannel] = useState<Channel | null>(null);
  // The channel or DM whose long-press sheet is open, on a phone
  const [actionsChannel, setActionsChannel] = useState<Channel | null>(null);
  const closeActionsSheet = useCallback(() => setActionsChannel(null), []);
  // The You sheet, opened from the phone's top bar or its You tab
  const [youSheetOpen, setYouSheetOpen] = useState(false);
  const youSheet = { open: youSheetOpen, setOpen: setYouSheetOpen };
  // The phone's bottom tab bar (PCORE-878): only on the Home, DMs and
  // Activity screens themselves, in the sidebar's phone layout, and not
  // while a sheet, the search or the keyboard is up
  const phone = useMediaQuery(PULL_TO_REFRESH_QUERY);
  const phoneTab: PhoneTab | null = /^\/organizations\/\d+\/?$/.test(location.pathname)
    ? "home"
    : /^\/organizations\/\d+\/dms\/?$/.test(location.pathname)
      ? "dms"
      : /^\/organizations\/\d+\/activity\/?$/.test(location.pathname)
        ? "activity"
        : null;
  const tabScreen = phone && phoneTab !== null;
  const modalOpen = useModalOpen(tabScreen);
  const typing = useTextEntryFocused(tabScreen);
  const showTabBar = tabScreen && !modalOpen && !typing && !youSheetOpen;
  const [sectionNameDialog, setSectionNameDialog] = useState<
    { mode: "create" } | { mode: "rename"; section: CustomSidebarSection } | null
  >(null);
  const [deletingSection, setDeletingSection] =
    useState<CustomSidebarSection | null>(null);
  const customSectionIds = new Set(customSections.map((section) => section.id));
  // Listed under one of the user's sections; a starred one stays in Starred
  const sectionOf = (channel: Channel) =>
    !channel.starred &&
    channel.sidebar_section_id != null &&
    customSectionIds.has(channel.sidebar_section_id)
      ? channel.sidebar_section_id
      : null;
  // Under "Unreads only" a row stays while it has unread or is open
  const shown = (channel: Channel) =>
    !unreadsOnly ||
    keptByUnreadsOnly(channel.id, unreadCounts, currentChannelId);
  const nothingUnread = [...channels, ...directMessages].every(
    (channel) => (unreadCounts[channel.id] || 0) === 0
  );

  // Right click or long press on a row offers "Mark as read" while it has
  // unread, the same mark_as_read as opening the channel,
  // "Star" or "Unstar", "Mute" or "Unmute", and "Move to section..." and
  // "Remove from section", and on a DM "Close conversation"
  const rowMenu = (channel: Channel, unreadCount: number) => [
    ...(unreadCount > 0
      ? [
          {
            label: "Mark as read",
            icon: CheckCheck,
            onSelect: () => {
              releaseUnreadHold(channel.id);
              markAsRead(channel.id);
            },
          },
        ]
      : []),
    channel.starred
      ? {
          label: "Unstar",
          icon: StarOff,
          onSelect: () => starChannel(channel.id, false),
        }
      : {
          label: "Star",
          icon: Star,
          onSelect: () => starChannel(channel.id, true),
        },
    {
      label: `${channel.muted ? "Unmute" : "Mute"} ${
        channel.kind === "direct_message" ? "conversation" : "channel"
      }`,
      icon: channel.muted ? Bell : BellOff,
      onSelect: () =>
        setNotificationLevel.mutate({
          channelId: channel.id,
          level: channel.muted ? "all" : "muted",
        }),
    },
    {
      label: "Move to section...",
      icon: FolderInput,
      onSelect: () => setMovingChannel(channel),
    },
    ...(sectionOf(channel) !== null
      ? [
          {
            label: "Remove from section",
            icon: FolderMinus,
            onSelect: () => sidebarSections.moveChannel(channel.id, null),
          },
        ]
      : []),
    ...(channel.kind === "direct_message"
      ? [
          {
            label: "Close conversation",
            icon: XCircle,
            onSelect: () => closeConversation.mutate(channel.id),
          },
        ]
      : []),
  ];

  // A pencil at the right end of a channel or DM with an unsent draft, once
  // it's read: unread or a badge wins, as in Slack (PCORE-921)
  const showsDraft = (channel: Channel, unreadCount: number) =>
    channelDraftIds.has(channel.id) && unreadCount === 0;

  // Unread messages that mention the user, a channel's number
  const mentionCount = (channel: Channel) => mentionCounts[channel.id] || 0;
  // Your Mentions shows those of every channel here
  const organizationMentions = channels.reduce(
    (sum, channel) => sum + mentionCount(channel),
    0
  );

  // A row's icon: plum while open, dimmed when muted (PCORE-841)
  const iconTone = (channel: Channel, isActive: boolean) =>
    isActive
      ? "text-parletto-plum"
      : `text-gray-400 ${channel.muted ? "opacity-60" : ""}`;

  const channelItem = (channel: Channel) => {
    const isActive = currentChannelId === String(channel.id);
    const unreadCount = unreadCounts[channel.id] || 0;
    const mentions = mentionCount(channel);
    const icon =
      channel.kind === "private_channel" ? (
        <span
          className={`mr-2 w-4 h-4 leading-none flex items-center justify-center ${iconTone(
            channel,
            isActive
          )}`}
          style={{ verticalAlign: "baseline" }}
        >
          <Lock className="w-4 h-4" />
        </span>
      ) : (
        <span
          className={`font-bold mr-2 text-sm w-4 h-4 flex items-center justify-center ${iconTone(
            channel,
            isActive
          )} ${isActive ? "font-semibold" : ""}`}
        >
          <Hash className="w-4 h-4" />
        </span>
      );

    return {
      icon,
      label: channel.name,
      draft: showsDraft(channel, unreadCount),
      to: `/organizations/${organizationId}/channels/${channel.id}`,
      isActive: (pathname: string) =>
        pathname.includes(`/channels/${channel.id}`),
      // As in Slack: unread makes the name bold, only mentions are counted
      unread: unreadCount > 0,
      muted: !!channel.muted,
      badge: mentions > 0 ? (mentions > 99 ? "99+" : mentions) : undefined,
      mentions: true,
      menuItems: rowMenu(channel, unreadCount),
      onPhoneLongPress: () => setActionsChannel(channel),
    };
  };

  const dmItem = (channel: Channel) => {
    const isActive = currentChannelId === String(channel.id);
    const unreadCount = unreadCounts[channel.id] || 0;
    // Only a one-to-one DM has a single person to show as online, or whose
    // status to show
    const otherUserId =
      channel.dm_user_ids?.length === 1 ? channel.dm_user_ids[0] : null;

    return {
      icon: (
        <span
          className={`relative mr-2 text-sm h-4 w-4 flex items-center justify-center ${iconTone(
            channel,
            isActive
          )} ${isActive ? "font-semibold" : ""}`}
        >
          <AtSign className="w-4 h-4" />
          {otherUserId !== null && isOnline(otherUserId) && (
            <OnlineDot className="absolute -bottom-1 -right-1" />
          )}
        </span>
      ),
      label: channel.name,
      afterLabel: otherUserId !== null && (
        <StatusEmoji status={statusFor(otherUserId)} className="ml-1.5" />
      ),
      draft: showsDraft(channel, unreadCount),
      to: `/organizations/${organizationId}/channels/${channel.id}`,
      isActive: (pathname: string) =>
        pathname.includes(`/channels/${channel.id}`),
      badge:
        unreadCount > 0 ? (unreadCount > 99 ? "99+" : unreadCount) : undefined,
      muted: !!channel.muted,
      menuItems: rowMenu(channel, unreadCount),
      onPhoneLongPress: () => setActionsChannel(channel),
    };
  };
  const dmIds = new Set(directMessages.map((channel) => channel.id));
  const itemFor = (channel: Channel) =>
    dmIds.has(channel.id) ? dmItem(channel) : channelItem(channel);

  // Starred rows move to their own section above Channels and Direct
  // messages, channels first, each keeping its badge and menu
  const starredChannels = ordered(
    [...channels, ...directMessages].filter(
      (channel) => channel.starred && shown(channel)
    ),
    "starred"
  );
  const starredItems = starredChannels.map(itemFor);
  // Rows in one of the user's sections leave Channels and Direct messages
  // for it, channels first
  const unstarred = (channel: Channel) =>
    !channel.starred && sectionOf(channel) === null && shown(channel);
  const unstarredChannels = ordered(channels.filter(unstarred), "channels");
  const unstarredChannelItems = unstarredChannels.map(channelItem);
  const unstarredDms = directMessages.filter(unstarred);
  const unstarredDmItems = unstarredDms.map(dmItem);
  const customSectionChannels = customSections.map((section) =>
    ordered(
      [...channels, ...directMessages].filter(
        (channel) => sectionOf(channel) === section.id && shown(channel)
      ),
      section.id
    )
  );
  // Alt+Shift+Up/Down opens the previous or next unread row, in sidebar
  // order with collapsed sections too
  useSidebarUnreadStepShortcut(
    [
      ...starredChannels,
      ...customSectionChannels.flat(),
      ...unstarredChannels,
      ...unstarredDms,
    ].map((channel) => ({
      id: channel.id,
      path: `/organizations/${organizationId}/channels/${channel.id}`,
      unread: stopsOnUnread(
        channel.muted,
        unreadCounts[channel.id] || 0,
        mentionCount(channel)
      ),
    })),
    currentChannelId
  );
  const customSectionConfigs = customSections.map((section, index) => {
    const inSection = (channel: Channel) => sectionOf(channel) === section.id;
    const items = customSectionChannels[index].map(itemFor);
    // Its rows' numbers: mentions in channels, unread in DMs
    const badge =
      channels
        .filter(inSection)
        .reduce((sum, channel) => sum + mentionCount(channel), 0) +
      directMessages
        .filter(inSection)
        .reduce((sum, channel) => sum + (unreadCounts[channel.id] || 0), 0);
    const unread = [...channels, ...directMessages]
      .filter(inSection)
      .some((channel) => (unreadCounts[channel.id] || 0) > 0);
    return {
      key: `custom-section-${section.id}`,
      title: section.name,
      customSectionId: section.id,
      collapsed: section.collapsed,
      onToggleCollapsed: () =>
        sidebarSections.setCollapsed(section.id, !section.collapsed),
      collapsedBadge: badge,
      collapsedBadgeLabel: {
        one: "mention or direct message",
        other: "mentions and direct messages",
      },
      collapsedUnread: unread,
      headerAction: (
        <SidebarMenuButton
          label={`${section.name} section options`}
          items={[
            {
              label: "Rename section",
              icon: Pencil,
              onSelect: () => setSectionNameDialog({ mode: "rename", section }),
            },
            ...(index > 0
              ? [
                  {
                    label: "Move section up",
                    icon: ArrowUp,
                    onSelect: () =>
                      sidebarSections.reorderSection(section.id, index - 1),
                  },
                ]
              : []),
            ...(index < customSections.length - 1
              ? [
                  {
                    label: "Move section down",
                    icon: ArrowDown,
                    onSelect: () =>
                      sidebarSections.reorderSection(section.id, index + 1),
                  },
                ]
              : []),
            {
              label: "Delete section",
              icon: Trash2,
              onSelect: () => setDeletingSection(section),
            },
            ...sortMenuItems(section.id),
          ]}
        >
          <Ellipsis className="w-4 h-4" />
        </SidebarMenuButton>
      ),
      items,
      empty: (
        <div className="px-4 py-1 text-xs text-gray-400">
          Use &ldquo;Move to section...&rdquo; in a channel&rsquo;s menu to add it here.
        </div>
      ),
    };
  });

  const channelsSection: SidebarSection = {
    title: "Channels",
    headerAction: (
      <div className="flex items-center gap-1 md:gap-0.5">
        <SidebarMenuButton
          label="Channel options"
          items={[
            {
              label: "New section",
              icon: FolderPlus,
              onSelect: () => setSectionNameDialog({ mode: "create" }),
            },
            ...sortMenuItems("channels"),
          ]}
        >
          <Ellipsis className="w-4 h-4" />
        </SidebarMenuButton>
        <Link
          to={channelsNewPath}
          className="inline-flex items-center justify-center gap-1 min-h-11 min-w-11 -my-1.5 -mr-1.5 md:min-h-0 md:min-w-0 md:my-0 md:mr-0 text-gray-400 hover:text-parletto-plum hover:bg-gray-50 rounded transition-colors cursor-pointer px-2 py-1"
          title={switcherLabel}
          aria-label={switcherLabel}
          aria-keyshortcuts={shortcut.ariaKeyShortcuts}
        >
          {/* A bare magnifier doesn't say "other channels" to a newcomer */}
          <span className="md:hidden text-xs font-medium">Browse</span>
          <Search className="w-4 h-4" />
          {/* Phones have no keyboard shortcut to advertise */}
          <kbd
            aria-hidden="true"
            className="hidden md:inline text-[0.625rem] font-mono border rounded px-1 text-gray-400"
          >
            {shortcut.kbd}
          </kbd>
        </Link>
      </div>
    ),
    loading: channelsLoading ? (
      <div className="px-4 py-2">
        <LoadingSpinner text="Loading..." size="sm" />
      </div>
    ) : undefined,
    items: channelsLoading ? undefined : unstarredChannelItems,
    empty:
      !channelsLoading && channels.length === 0 ? (
        <div className="px-4 py-2 text-center text-gray-500">
          <p className="text-sm mb-2">No channels yet</p>
          <Link
            to={channelsNewPath}
            className="text-parletto-plum hover:text-parletto-plum/90 text-sm font-medium underline"
          >
            Create one
          </Link>
        </div>
      ) : undefined,
  };
  const directMessagesSection: SidebarSection = {
    title: "Direct messages",
    headerAction: (
      <div className="flex items-center gap-1 md:gap-0.5">
        {/* Newest activity first, or A–Z */}
        <SidebarMenuButton
          label="Direct message options"
          items={sortMenuItems("direct-messages")}
        >
          <Ellipsis className="w-4 h-4" />
        </SidebarMenuButton>
        <Link
          to={dmsNewPath}
          className="inline-flex items-center justify-center min-h-11 min-w-11 -my-1.5 -mr-1.5 md:min-h-0 md:min-w-0 md:my-0 md:mr-0 text-gray-400 hover:text-parletto-plum px-2 py-1 rounded cursor-pointer"
          title="New direct message"
          aria-label="New direct message"
        >
          <Plus className="w-4 h-4" />
        </Link>
      </div>
    ),
    loading: dmsLoading ? (
      <div className="px-4 py-2 text-gray-500 text-sm">Loading...</div>
    ) : undefined,
    items: dmsLoading ? undefined : unstarredDmItems,
    empty:
      !dmsLoading && directMessages.length === 0 ? (
        <div className="px-4 py-2 text-gray-400 text-sm">No recent DMs</div>
      ) : undefined,
  };

  const config: SidebarConfig = {
    navLabel: SIDEBAR_NAV_LABEL,
    // The phone's channel list: its rows, sections and Threads' bold
    onPullToRefresh: () =>
      refreshScreen(
        queryClient,
        ["channels", "directMessages", "sidebarSections", "threadsUnread"].map(
          (key) => [key, currentOrganization?.id]
        )
      ),
    // Search, and the "Unreads only" filter beside it as in Slack
    header: currentOrganization ? (
      <div className="flex items-start">
        <div className="flex-1 min-w-0">
          <MessageSearch organizationId={organizationId ?? currentOrganization.id} />
        </div>
        <button
          type="button"
          onClick={sidebarPreferences.toggleUnreadsOnly}
          aria-pressed={unreadsOnly}
          aria-label="Unreads only"
          title={unreadsOnly ? "Show all channels and DMs" : "Show only unreads"}
          data-unreads-only-toggle
          className={`group inline-flex items-center justify-center shrink-0 w-11 h-11 -mt-0.5 -ml-2 mr-1 md:w-8 md:h-8 md:mt-0 md:mr-2 cursor-pointer ${
            unreadsOnly ? "text-parletto-plum" : "text-gray-400 hover:text-parletto-plum"
          }`}
        >
          {/* 44px hit area on a phone, around a box the search field's height */}
          <span
            className={`w-9 h-9 md:w-8 md:h-8 rounded flex items-center justify-center transition-colors ${
              unreadsOnly ? "bg-parletto-plum/10" : "group-hover:bg-gray-50"
            }`}
          >
            <ListFilter className="w-4 h-4" aria-hidden="true" />
          </span>
        </button>
      </div>
    ) : undefined,
    sections: [
      {
        title: "Activity",
        collapsed: activitySection.collapsed,
        onToggleCollapsed: activitySection.toggle,
        // Mentions in channels and in thread replies; bold for any unread
        // message or thread with new replies
        collapsedBadge: organizationMentions + threadsUnread.mentions,
        collapsedBadgeLabel: { one: "mention", other: "mentions" },
        collapsedUnread: organizationUnread > 0 || threadsUnread.threads > 0,
        items: [
          // On phones the org root shows only this sidebar, so Home opens the
          // dashboard. Desktop already shows it beside the sidebar.
          ...(organizationId
            ? [
                {
                  icon: (
                    <span
                      className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                        isHome ? "text-parletto-plum font-semibold" : "text-gray-400"
                      }`}
                    >
                      <House className="w-4 h-4" />
                    </span>
                  ),
                  label: "Home",
                  to: homePath,
                  isActive: (pathname: string) => pathname.endsWith("/home"),
                  mobileOnly: true,
                },
              ]
            : []),
          {
            icon: (
              <span
                className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                  location.pathname.endsWith("/unreads")
                    ? "text-parletto-plum font-semibold"
                    : "text-gray-400"
                }`}
              >
                <Inbox className="w-4 h-4" />
              </span>
            ),
            label: "Unreads",
            to: unreadsPath,
            isActive: (pathname: string) => pathname.endsWith("/unreads"),
            badge:
              organizationUnread > 0
                ? organizationUnread > 99
                  ? "99+"
                  : organizationUnread
                : undefined,
          },
          // Only with something to catch up on
          ...(organizationUnread > 0 || location.pathname.endsWith("/catch-up")
            ? [
                {
                  icon: (
                    <span
                      className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                        location.pathname.endsWith("/catch-up")
                          ? "text-parletto-plum font-semibold"
                          : "text-gray-400"
                      }`}
                    >
                      <Layers className="w-4 h-4" />
                    </span>
                  ),
                  label: "Catch up",
                  to: catchUpPath,
                  isActive: (pathname: string) => pathname.endsWith("/catch-up"),
                },
              ]
            : []),
          {
            icon: (
              <span
                className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                  location.pathname.includes("/mentions")
                    ? "text-parletto-plum font-semibold"
                    : "text-gray-400"
                }`}
              >
                <AtSign className="w-4 h-4" />
              </span>
            ),
            label: "Your Mentions",
            to: mentionsPath,
            isActive: (pathname: string) => pathname.includes("/mentions"),
            badge: organizationMentions > 0 ? organizationMentions : undefined,
            mentions: true,
          },
          {
            icon: (
              <span
                className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                  location.pathname.endsWith("/saved")
                    ? "text-parletto-plum font-semibold"
                    : "text-gray-400"
                }`}
              >
                <Bookmark className="w-4 h-4" />
              </span>
            ),
            label: "Saved",
            to: savedPath,
            isActive: (pathname: string) => pathname.endsWith("/saved"),
            badge: savedCount > 0 ? savedCount : undefined,
            badgeLabel: { one: "saved message", other: "saved messages" },
          },
          {
            icon: (
              <span
                className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                  location.pathname.endsWith("/drafts")
                    ? "text-parletto-plum font-semibold"
                    : "text-gray-400"
                }`}
              >
                <Pencil className="w-4 h-4" />
              </span>
            ),
            label: "Drafts",
            to: draftsPath,
            isActive: (pathname: string) => pathname.endsWith("/drafts"),
            badge: drafts.length > 0 ? drafts.length : undefined,
            badgeLabel: { one: "draft", other: "drafts" },
          },
          {
            icon: (
              <span
                className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                  location.pathname.endsWith("/threads")
                    ? "text-parletto-plum font-semibold"
                    : "text-gray-400"
                }`}
              >
                <MessagesSquare className="w-4 h-4" />
              </span>
            ),
            label: "Threads",
            // Bold while any thread has new replies, as in Slack: opening
            // the channel leaves it, only opening each thread clears it.
            // The number of replies that mention the user, otherwise the
            // number of threads with new replies, so they show from any
            // channel: "N new replies" is per thread on the page
            unread: threadsUnread.threads > 0,
            afterLabel:
              threadsUnread.threads > 0 && threadsUnread.mentions === 0 ? (
                <span
                  data-threads-count
                  className="bg-parletto-plum text-off-white text-xs min-w-5 h-5 px-1 rounded-full flex items-center justify-center ml-2"
                >
                  {threadsUnread.threads > 99 ? "99+" : threadsUnread.threads}
                  <span className="sr-only">
                    {threadsUnread.threads === 1
                      ? " thread with new replies"
                      : " threads with new replies"}
                  </span>
                </span>
              ) : threadsUnread.mentions > 0 ? (
                <span
                  data-threads-mentions
                  className="bg-parletto-plum text-off-white text-xs min-w-5 h-5 px-1 rounded-full flex items-center justify-center ml-2"
                >
                  {threadsUnread.mentions > 99 ? "99+" : threadsUnread.mentions}
                  <span className="sr-only">
                    {threadsUnread.mentions === 1
                      ? " new reply mentions you"
                      : " new replies mention you"}
                  </span>
                </span>
              ) : undefined,
            to: threadsPath,
            isActive: (pathname: string) => pathname.endsWith("/threads"),
          },
          {
            icon: (
              <span
                className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                  location.pathname.endsWith("/people")
                    ? "text-parletto-plum font-semibold"
                    : "text-gray-400"
                }`}
              >
                <Users className="w-4 h-4" />
              </span>
            ),
            label: "People",
            to: peoplePath,
            isActive: (pathname: string) => pathname.endsWith("/people"),
          },
          {
            icon: (
              <span
                className={`mr-2 text-sm h-4 w-4 flex items-center justify-center ${
                  location.pathname.endsWith("/files")
                    ? "text-parletto-plum font-semibold"
                    : "text-gray-400"
                }`}
              >
                <Files className="w-4 h-4" />
              </span>
            ),
            label: "Files",
            to: filesPath,
            isActive: (pathname: string) => pathname.endsWith("/files"),
          },
        ],
      },
      // Nothing left to read under "Unreads only"
      ...(unreadsOnly && nothingUnread && !channelsLoading && !dmsLoading
        ? [
            {
              title: "Unreads only",
              key: "unreads-only-caught-up",
              items: [],
              empty: (
                <div className="px-4 py-1 text-sm text-gray-500" data-caught-up>
                  <p>You&rsquo;re all caught up</p>
                  <Link
                    to={unreadsPath}
                    className="inline-flex items-center min-h-11 md:min-h-0 md:mt-1 text-parletto-plum hover:text-parletto-plum/90 font-medium underline"
                  >
                    Open Unreads
                  </Link>
                </div>
              ),
            },
          ]
        : []),
      ...(starredItems.length > 0
        ? [
            {
              title: "Starred",
              headerAction: (
                <SidebarMenuButton label="Starred options" items={sortMenuItems("starred")}>
                  <Ellipsis className="w-4 h-4" />
                </SidebarMenuButton>
              ),
              items: starredItems,
            },
          ]
        : []),
      // Under "Unreads only" a section with nothing left goes away
      ...customSectionConfigs.filter(
        (section) => !unreadsOnly || section.items.length > 0
      ),
      ...[channelsSection, directMessagesSection].filter(
        (section) =>
          !unreadsOnly || !!section.loading || (section.items?.length ?? 0) > 0
      ),
    ],
  };

  useEffect(() => {
    const checkScreenSize = () => {
      setIsDesktop(window.innerWidth >= 768); // md breakpoint
    };

    checkScreenSize();
    window.addEventListener("resize", checkScreenSize);
    return () => window.removeEventListener("resize", checkScreenSize);
  }, []);

  // Show loading state while organizations are being fetched
  if (!user) {
    return <>{children}</>;
  }

  // Wait for organizations to load before checking currentOrganization
  if (loading) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

  if (!currentOrganization) {
    return <>{children}</>;
  }

  // Check if we're on a channel/DM/mentions page (not the index)
  const isChannelView =
    location.pathname.includes("/channels/") ||
    location.pathname.includes("/dms/") ||
    location.pathname.endsWith("/dms") ||
    location.pathname.includes("/mentions") ||
    location.pathname.endsWith("/activity") ||
    location.pathname.endsWith("/saved") ||
    location.pathname.endsWith("/drafts") ||
    location.pathname.endsWith("/unreads") ||
    location.pathname.endsWith("/catch-up") ||
    location.pathname.endsWith("/threads") ||
    location.pathname.endsWith("/people") ||
    location.pathname.endsWith("/files") ||
    location.pathname.endsWith("/share") ||
    isHome ||
    location.pathname.includes("/channels/new") ||
    location.pathname.includes("/dms/new");

  // Check if we're viewing a thread
  const isThreadView = location.pathname.includes("/threads/");

  // On mobile, only show content when a channel is selected
  // On desktop, always show content
  const shouldShowContent = () => {
    return isChannelView || isThreadView;
  };

  return (
    <div className="h-full flex flex-col md:flex-row">
      <OrganizationsSidebar
        onMarkAllRead={
          markAllRead.hasUnread ? markAllRead.markAllRead : undefined
        }
        welcomeMessage={
          currentOrganization?.has_welcome_message
            ? { to: `/organizations/${currentOrganization.id}?welcome=1` }
            : undefined
        }
        manualAway={{ away: manualAway.away, onToggle: manualAway.toggle }}
        youSheet={youSheet}
      />
      <div role="status" className="sr-only">
        {markAllRead.announcement}
      </div>
      <ConnectionAnnouncer />
      <SectionNameDialog
        isOpen={sectionNameDialog !== null}
        title={sectionNameDialog?.mode === "rename" ? "Rename section" : "New section"}
        confirmText={sectionNameDialog?.mode === "rename" ? "Save" : "Create"}
        initialName={
          sectionNameDialog?.mode === "rename" ? sectionNameDialog.section.name : ""
        }
        onSubmit={async (name) =>
          sectionNameDialog?.mode === "rename"
            ? sidebarSections.renameSection(sectionNameDialog.section.id, name)
            : !!(await sidebarSections.createSection(name))
        }
        onClose={() => setSectionNameDialog(null)}
      />
      <ChannelActionsSheet
        channel={actionsChannel}
        unreadCount={actionsChannel ? unreadCounts[actionsChannel.id] || 0 : 0}
        inSection={actionsChannel ? sectionOf(actionsChannel) !== null : false}
        onClose={closeActionsSheet}
        onMarkRead={(channel) => {
          releaseUnreadHold(channel.id);
          markAsRead(channel.id);
        }}
        onSetStarred={(channel, starred) => starChannel(channel.id, starred)}
        onMoveToSection={setMovingChannel}
        onRemoveFromSection={(channel) => sidebarSections.moveChannel(channel.id, null)}
        onLeft={(channel) => {
          if (currentChannelId === String(channel.id)) {
            navigate(`/organizations/${organizationId ?? currentOrganization?.id}`);
          }
        }}
        onCloseConversation={(channel) => closeConversation.mutate(channel.id)}
        // Opens the new channel, as Slack does; the channel_converted push
        // moves it in the sidebar
        onConverted={(channel) => {
          queryClient.invalidateQueries({ queryKey: ["channel", channel.id] });
          toast.success(`Converted to #${channel.name}`);
          navigate(`/organizations/${organizationId ?? currentOrganization?.id}/channels/${channel.id}`);
        }}
      />
      <MoveToSectionDialog
        channel={movingChannel}
        sections={customSections}
        onMove={(sectionId) =>
          movingChannel && sidebarSections.moveChannel(movingChannel.id, sectionId)
        }
        onCreateAndMove={async (name) => {
          const section = await sidebarSections.createSection(name);
          if (!section || !movingChannel) return false;
          await sidebarSections.moveChannel(movingChannel.id, section.id);
          return true;
        }}
        onClose={() => setMovingChannel(null)}
      />
      <ConfirmDialog
        isOpen={deletingSection !== null}
        onClose={() => setDeletingSection(null)}
        variant="danger"
        icon={<Trash2 className="w-5 h-5" />}
        title={`Delete the ${deletingSection?.name ?? ""} section?`}
        description="Its channels and direct messages go back to Channels and Direct messages."
        confirmText="Delete section"
        onConfirm={() => {
          if (deletingSection) sidebarSections.deleteSection(deletingSection.id);
          setDeletingSection(null);
        }}
      />
      <NotificationsPrompt />
      <SidebarLayout config={config} shouldShowContent={shouldShowContent}>
        {/* Hide channel view on mobile when viewing thread */}
        <div
          className={`flex-1 flex flex-col overflow-hidden ${
            isThreadView && !isDesktop ? "hidden" : ""
          }`}
        >
          {children}
        </div>
      </SidebarLayout>
      {showTabBar && phoneTab && (
        <PhoneTabBar
          organizationId={currentOrganization.id}
          active={phoneTab}
          homeUnread={organizationUnread}
          away={manualAway.away}
          onOpenYou={() => setYouSheetOpen(true)}
        />
      )}
    </div>
  );
};
