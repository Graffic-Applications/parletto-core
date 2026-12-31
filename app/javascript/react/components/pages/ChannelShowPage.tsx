import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { channelsService } from "../../lib/services/channels";
import { Header } from "../layout/Header";
import { MessageList, MessageListHandle } from "../messages/MessageList";
import { MessageForm } from "../messages/MessageForm";
import { ChannelIntro } from "../messages/ChannelIntro";
import { ChannelDocsPanel } from "../documents/ChannelDocsPanel";
import { MessageSearchOverlay } from "../search/MessageSearch";
import {
  CHANNEL_VIEW_PARAM,
  ChannelView,
  COMMENT_PARAM,
  DOCUMENT_PARAM,
  ChannelViewTabs,
  channelViewPanelId,
  channelViewTabId,
} from "../documents/ChannelViewTabs";
import { CHANNEL_COLUMN_ID } from "../../lib/hooks/useThreadPanelResize";
import { useAuth } from "../../contexts/AuthContext";
import {
  cacheConversationChannel,
  readCachedConversation,
} from "../../lib/utils/organizationCache";
import {
  useNotifications,
  useNotificationSubscription,
} from "../../contexts/NotificationsContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import {
  useOrganizationRole,
  useChannels,
  useDirectMessages,
} from "../../lib/hooks";
import { useReadMarker } from "../../lib/hooks/useReadMarker";
import { useStarChannel } from "../../lib/hooks/useStarChannel";
import {
  useLeaveChannel,
  useCloseConversation,
  useSetNotificationLevel,
} from "../../lib/hooks/useChannelMembershipMutations";
import { useMediaQuery } from "../../lib/hooks/useMediaQuery";
import { usePaneShortcuts } from "../../lib/hooks/useNavigationShortcuts";
import { DeleteChannelChoiceDialog } from "../dialogs/DeleteChannelChoiceDialog";
import { DeleteChannelConfirmDialog } from "../dialogs/DeleteChannelConfirmDialog";
import { ArchiveChannelDialog } from "../dialogs/ArchiveChannelDialog";
import type { SlashChannelActions } from "../../lib/hooks/useSlashCommands";
import {
  LeaveChannelDialog,
  leaveNeedsConfirmation,
} from "../dialogs/LeaveChannelDialog";
import { MakeChannelPrivateDialog } from "../dialogs/MakeChannelPrivateDialog";
import { ConvertToChannelDialog } from "../dialogs/ConvertToChannelDialog";
import { ChannelMembersDialog } from "../dialogs/ChannelMembersDialog";
import { RenameChannelDialog } from "../dialogs/RenameChannelDialog";
import { RemoveChannelMemberDialog } from "../dialogs/RemoveChannelMemberDialog";
import { ChannelTopicDialog } from "../dialogs/ChannelTopicDialog";
import { ChannelBookmarkDialog } from "../dialogs/ChannelBookmarkDialog";
import {
  CHANNEL_DETAILS_SELECTOR,
  ChannelDetailsDialog,
  ChannelDetailsTab,
} from "../dialogs/ChannelDetailsDialog";
import {
  ChannelBookmarksBar,
  channelBookmarksQueryKey,
} from "../layout/ChannelBookmarksBar";
import {
  ChannelPinsProvider,
  useChannelPins,
} from "../../contexts/ChannelPinsContext";
import { ChannelMentionKeywordsContext } from "../../contexts/ChannelMentionKeywordsContext";
import { UnresolvedMentionsPlaceContext } from "../../contexts/UnresolvedMentionsPlaceContext";
import { ChannelPreviewContext } from "../../contexts/ChannelPreviewContext";
import AddPeopleToChannelDialog from "../forms/AddPeopleToChannelDialog";
import { Button, LoadingSpinner } from "../ui";
import { ApiError } from "../../lib/api";
import type {
  Channel,
  ChannelBookmark,
  ChannelWithMembership,
  NotificationLevel,
} from "../../types";
import { ConnectionBar } from "../layout/ConnectionBar";
import { extractErrorMessage } from "../../lib/utils/errorHandling";
import {
  composerLabel,
  messageListLabel,
  alsoSendLabel,
  threadChannelLabel,
} from "../../lib/utils/composerLabel";
import {
  CHANNEL_NOT_FOUND_EVENT,
  ChannelNotFoundDetail,
  channelRedirectPath,
  isNotFoundError,
  reportChannelNotFound,
} from "../../lib/utils/channelAccess";
import {
  MESSAGE_LINK_PARAM,
  parseMessageLinkParam,
} from "../../lib/utils/messageLinks";
import {
  openMessageSearch,
  searchInChannelQuery,
  searchInConversationQuery,
} from "../../lib/utils/messageSearchFilters";

// Tailwind's md, where the layout turns from a phone's to a computer's
const DESKTOP_QUERY = "(min-width: 768px)";

// In place of the composer and thread replies in Parletto's welcome DM
const SYSTEM_DM_NOTE = "Parletto sends tips here. It can't read replies.";

// The channel's pins are shared by the header and every message's menu
export const ChannelShowPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  return (
    <ChannelPinsProvider channelId={id ? parseInt(id, 10) : 0}>
      <ChannelShowPageContent />
    </ChannelPinsProvider>
  );
};

const ChannelShowPageContent: React.FC = () => {
  const { id, rootId, organizationId } = useParams<{
    id: string;
    rootId?: string;
    organizationId?: string;
  }>();
  const navigate = useNavigate();
  const { user, issueAssetCookie } = useAuth();
  const { markAsRead, releaseUnreadHold } = useNotifications();
  const queryClient = useQueryClient();
  const { data: userRole } = useOrganizationRole();
  const { currentOrganization } = useOrganization();
  const channelId = id ? parseInt(id, 10) : 0;
  const threadRootId = rootId ? parseInt(rootId, 10) : undefined;
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedMessageId = parseMessageLinkParam(
    searchParams.get(MESSAGE_LINK_PARAM)
  );
  const [showChoiceDialog, setShowChoiceDialog] = useState(false);
  // /archive asks first
  const [showArchiveDialog, setShowArchiveDialog] = useState(false);
  const [showDeleteConfirmDialog, setShowDeleteConfirmDialog] = useState(false);
  const [showMakePrivateDialog, setShowMakePrivateDialog] = useState(false);
  const [showConvertDialog, setShowConvertDialog] = useState(false);
  const [showMembersDialog, setShowMembersDialog] = useState(false);
  const [showAddPeopleDialog, setShowAddPeopleDialog] = useState(false);
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [showTopicDialog, setShowTopicDialog] = useState(false);
  // /remove asks "Remove Bo from #design?" first
  const [removingMember, setRemovingMember] = useState<{
    id: number;
    name: string;
  } | null>(null);
  // "Leave #name?", for a private channel
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  // The channel details, open on this tab
  const [detailsTab, setDetailsTab] = useState<ChannelDetailsTab | null>(
    null
  );
  // Open with null to add a bookmark, or with the one being edited
  const [bookmarkDialog, setBookmarkDialog] = useState<{
    bookmark: ChannelBookmark | null;
  } | null>(null);
  const messageListRef = useRef<MessageListHandle>(null);
  const channelPins = useChannelPins();
  // The phone's full-screen search, with the text it opened with
  const [searchOverlayQuery, setSearchOverlayQuery] = useState<string | null>(
    null
  );

  const {
    data: channelData,
    isLoading,
    error: channelError,
    refetch: refetchChannel,
    dataUpdatedAt: channelUpdatedAt,
    fetchStatus: channelFetchStatus,
  } = useQuery({
    queryKey: ["channel", channelId],
    queryFn: async () => {
      // Ensure asset cookie is set before loading channel data (which includes messages)
      // This prevents race conditions where images fail to load
      await issueAssetCookie();
      const response = await channelsService.show(channelId);
      if (user) cacheConversationChannel(user.id, response.channel);
      return response;
    },
    // Opened offline, or while it loads: the channel as last seen here
    // (PCORE-879)
    placeholderData: () => {
      const cached = user
        ? readCachedConversation(user.id, channelId)?.channel
        : undefined;
      return cached ? { channel: cached } : undefined;
    },
    enabled: !!channelId,
    // A 404 means the channel is gone or the user isn't (or is no longer) a
    // member; retrying only delays the "not found" state
    retry: (failureCount, error) =>
      !isNotFoundError(error) && failureCount < 1,
  });

  // After a failed refetch react-query keeps the old data, so check the error
  const channelNotFound = isNotFoundError(channelError);
  // A load that failed for another reason (the network) keeps the channel
  // as last seen on this device (PCORE-879)
  const loadedChannel = channelNotFound
    ? undefined
    : (channelData?.channel ??
      (channelError && user
        ? readCachedConversation(user.id, channelId)?.channel
        : undefined));

  // Get channels list to find General channel
  const { data: channels = [] } = useChannels();
  const { data: directMessages = [] } = useDirectMessages();

  // While the channel loads, the header and the composer show from its
  // sidebar entry (the user is a member of everything listed there), and
  // only the messages wait (PCORE-732). A channel the sidebar doesn't have
  // (a link to another organization's, or a public one not joined) waits
  // for the channel itself.
  const listedChannel = isLoading
    ? [...channels, ...directMessages].find(
        (c) =>
          c.id === channelId &&
          (!organizationId || c.organization_id === Number(organizationId))
      )
    : undefined;
  const channel: ChannelWithMembership | undefined =
    loadedChannel ?? (listedChannel && { ...listedChannel, is_member: true });
  const notificationLevel: NotificationLevel =
    channel?.membership?.notification_level ??
    (channel?.membership?.muted ? "muted" : "all");
  const isStarred = channel?.starred ?? false;
  const starChannel = useStarChannel();

  // A DM's menus say "Pin to conversation"
  const setPinPlace = channelPins?.setPlace;
  const isDirectMessage = channel?.kind === "direct_message";
  useEffect(() => {
    setPinPlace?.(isDirectMessage ? "conversation" : "channel");
  }, [setPinPlace, isDirectMessage]);

  // A channel in another of the user's organizations (a link or
  // notification from another tab or device): go there once (PCORE-610)
  const otherOrganizationPath = channelNotFound
    ? channelRedirectPath(channelError)
    : null;
  useEffect(() => {
    if (!otherOrganizationPath) return;
    const thread = rootId ? `/threads/${rootId}` : "";
    navigate(`${otherOrganizationPath}${thread}${window.location.search}`, {
      replace: true,
    });
  }, [otherOrganizationPath, rootId, navigate]);

  // A channel the user just lost access to may still be in the sidebar
  useEffect(() => {
    if (!channelNotFound) return;
    queryClient.invalidateQueries({
      queryKey: ["channels", currentOrganization?.id],
    });
    queryClient.invalidateQueries({
      queryKey: ["directMessages", currentOrganization?.id],
    });
  }, [channelNotFound, queryClient, currentOrganization?.id]);

  // A request inside the channel (messages, reactions, threads, sending) got
  // a 404: reload the channel to find out whether the user lost access (the
  // page then shows "Channel not found") or only that message is gone
  useEffect(() => {
    const handleNotFound = async (event: Event) => {
      const { channelId: reportedId, missingItemMessage } = (
        event as CustomEvent<ChannelNotFoundDetail>
      ).detail;
      if (reportedId !== channelId) return;

      await queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      const state = queryClient.getQueryState(["channel", channelId]);
      if (!isNotFoundError(state?.error)) {
        toast.error(missingItemMessage || "That message is no longer available.");
      }
    };

    window.addEventListener(CHANNEL_NOT_FOUND_EVENT, handleNotFound);
    return () =>
      window.removeEventListener(CHANNEL_NOT_FOUND_EVENT, handleNotFound);
  }, [channelId, queryClient]);

  const handleMutationError = (fallback: string) => (error: unknown) => {
    if (reportChannelNotFound(error, channelId)) return;
    toast.error(extractErrorMessage(error, fallback));
  };

  // Check if channel belongs to current organization when organization changes
  useEffect(() => {
    // Only check if we have both channel data and organization ID
    if (
      !isLoading &&
      channel &&
      organizationId &&
      channel.organization_id !== Number(organizationId)
    ) {
      // Channel doesn't belong to current organization, redirect to General channel
      const generalChannel = channels.find(
        (c) =>
          c.name === "General" && c.organization_id === Number(organizationId)
      );

      if (generalChannel) {
        navigate(
          `/organizations/${organizationId}/channels/${generalChannel.id}`,
          {
            replace: true,
          }
        );
      } else if (channels.length > 0) {
        // If General not found but we have channels, use first channel
        const firstChannel = channels[0];
        navigate(
          `/organizations/${organizationId}/channels/${firstChannel.id}`,
          {
            replace: true,
          }
        );
      } else {
        // Fallback to organization index if no channels found yet
        navigate(`/organizations/${organizationId}`, { replace: true });
      }
    }
  }, [channel, organizationId, channels, navigate, isLoading]);

  // Remember the channel or DM, once it opens as a member in this
  // organization, so switching back here opens it again (PCORE-619).
  // Not a preview of a public channel the user hasn't joined.
  const visitedChannelId =
    loadedChannel?.is_member &&
    loadedChannel.organization_id === Number(organizationId)
      ? loadedChannel.id
      : null;
  useEffect(() => {
    if (!visitedChannelId) return;
    channelsService.visit(visitedChannelId).catch(() => {
      // Only a convenience: the switch then opens the organization's home
    });
  }, [visitedChannelId]);

  // Removed from this channel by someone else ("Remove from channel"):
  // it closes, as in Slack, rather than turning into a preview
  useNotificationSubscription((data) => {
    if (data.type !== "channel_removed" || data.channel_id !== channelId) return;
    queryClient.removeQueries({ queryKey: ["channel", channelId] });
    toast(`You were removed from #${data.channel_name}`);
    navigate(organizationId ? `/organizations/${organizationId}` : "/");
  });

  // Made private while previewing it: it closes, as for anyone else
  // outside it, who can no longer open it
  useNotificationSubscription((data) => {
    if (
      data.type !== "channel_updated" ||
      data.channel_id !== channelId ||
      data.channel_kind !== "private_channel" ||
      loadedChannel?.is_member !== false
    )
      return;
    queryClient.removeQueries({ queryKey: ["channel", channelId] });
    toast(`#${data.channel_name} is now a private channel`);
    navigate(organizationId ? `/organizations/${organizationId}` : "/");
  });

  // Determine if user can delete channel
  // User can delete if they're an owner and channel is not "General" or a
  // DM (a DM has Close conversation instead; the server refuses it too)
  // Note: We could also check if user is the creator, but created_by_id is not in the API response
  const isOwner = userRole === "owner";
  const canDelete = channel
    ? channel.name !== "General" &&
      channel.kind !== "direct_message" &&
      isOwner
    : false;
  // The server decides: never for DMs, creator or owner for private channels
  const canAddPeople = !!channel?.can_add_members;
  // Same, but the General channel keeps its name
  const canRename = !!channel?.can_rename;
  // Any member of a public channel, creator or owner for a private one
  const canEditTopic = !!channel?.can_edit_description;
  // Announcement channels: owners and the channel's managers set it (the
  // server decides; owners while it loads from its sidebar entry), and
  // everyone but owners gets a notice instead of the composer (the server
  // refuses their posts too)
  const canSetPostingRestriction =
    channel?.can_set_posting_restriction ??
    (isOwner && channel?.kind !== "direct_message");
  const postingRestricted =
    !!channel?.only_owners_can_post && userRole !== undefined && !isOwner;
  // A public channel the user hasn't joined opens read-only, with a Join bar
  // in place of the composer
  const previewing = channel?.is_member === false;
  // Parletto's welcome DM takes no messages or replies (the server
  // refuses them too)
  const systemDm = !!channel?.system_dm;
  // Channels have a Docs tab (?tab=docs, and &doc=<id> for an open
  // document; ?tab=canvas from before documents opens it too); DMs only
  // their messages. A computer shows the tabs in the header row, a phone
  // under it.
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const hasDocs = !!channel && channel.kind !== "direct_message";
  const viewParam = searchParams.get(CHANNEL_VIEW_PARAM);
  const view: ChannelView =
    hasDocs && (viewParam === "docs" || viewParam === "canvas")
      ? "docs"
      : "messages";
  const openDocumentId =
    Number.parseInt(searchParams.get(DOCUMENT_PARAM) ?? "", 10) || null;
  const openCommentThreadId =
    Number.parseInt(searchParams.get(COMMENT_PARAM) ?? "", 10) || null;
  const showView = (next: ChannelView) =>
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (next === "docs") params.set(CHANNEL_VIEW_PARAM, "docs");
      else params.delete(CHANNEL_VIEW_PARAM);
      params.delete(DOCUMENT_PARAM);
      params.delete(COMMENT_PARAM);
      return params;
    });
  // The composer's Create → Document: to the Docs tab, which makes one as
  // its New document does (PCORE-913)
  const [newDocumentRequested, setNewDocumentRequested] = useState(false);
  const newDocument = () => {
    setNewDocumentRequested(true);
    showView("docs");
  };
  const openDocument = (documentId: number | null) =>
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      params.set(CHANNEL_VIEW_PARAM, "docs");
      params.delete(COMMENT_PARAM);
      if (documentId === null) params.delete(DOCUMENT_PARAM);
      else params.set(DOCUMENT_PARAM, String(documentId));
      return params;
    });

  // Shows a topic saved from the dialog or with /topic
  const applyTopic = (saved: Channel) => {
    queryClient.setQueryData<typeof channelData>(
      ["channel", channelId],
      (current) =>
        current && {
          ...current,
          channel: {
            ...current.channel,
            description: saved.description ?? null,
          },
        }
    );
    queryClient.invalidateQueries({
      queryKey: ["channels", currentOrganization?.id],
    });
  };

  // Only fetched while one of the dialogs needs it (shared with the members
  // dialog's query)
  const { data: channelMembers = [] } = useQuery({
    queryKey: ["channelMembers", channelId],
    queryFn: () => channelsService.members(channelId),
    enabled: !!channelId && showAddPeopleDialog,
  });

  const openAddPeople = () => {
    setShowMembersDialog(false);
    setShowAddPeopleDialog(true);
  };

  const unarchiveMutation = useMutation({
    mutationFn: () => channelsService.unarchive(channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["directMessages", currentOrganization?.id],
      });
      toast.success("Channel unarchived successfully");
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && error.status === 403) {
        toast.error(
          "Only an organization owner or the person who created this channel can unarchive it."
        );
        return;
      }
      handleMutationError("Failed to unarchive channel")(error);
    },
  });

  const notificationLevelMutation = useSetNotificationLevel(
    channelId,
    handleMutationError
  );

  const postingRestrictionMutation = useMutation({
    mutationFn: (onlyOwnersCanPost: boolean) =>
      channelsService.update(channelId, {
        only_owners_can_post: onlyOwnersCanPost,
      }),
    onSuccess: ({ channel: saved }) => {
      queryClient.setQueryData<typeof channelData>(
        ["channel", channelId],
        (current) =>
          current && {
            ...current,
            channel: {
              ...current.channel,
              only_owners_can_post: !!saved.only_owners_can_post,
            },
          }
      );
      toast.success(
        saved.only_owners_can_post
          ? "Only owners can post in this channel now"
          : "Everyone can post in this channel now"
      );
    },
    onError: handleMutationError("Failed to change who can post"),
  });

  const joinLeaveMessagesMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      channelsService.update(channelId, { join_leave_messages_enabled: enabled }),
    onSuccess: ({ channel: saved }) => {
      queryClient.setQueryData<typeof channelData>(
        ["channel", channelId],
        (current) =>
          current && {
            ...current,
            channel: {
              ...current.channel,
              join_leave_messages_enabled: saved.join_leave_messages_enabled !== false,
            },
          }
      );
      toast.success(
        saved.join_leave_messages_enabled !== false
          ? "People joining or leaving will be shown in this channel"
          : "People joining or leaving won't be shown in this channel"
      );
    },
    onError: handleMutationError("Failed to change join and leave messages"),
  });

  // One way: the lock shows at once here, and the channel_updated broadcast
  // updates everyone else
  const makePrivateMutation = useMutation({
    mutationFn: () => channelsService.update(channelId, { private: true }),
    onSuccess: ({ channel: saved }) => {
      queryClient.setQueryData<typeof channelData>(
        ["channel", channelId],
        (current) =>
          current && {
            ...current,
            channel: { ...current.channel, kind: saved.kind, can_make_private: false },
          }
      );
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      setShowMakePrivateDialog(false);
      toast.success(`#${saved.name} is now a private channel`);
    },
    onError: handleMutationError("Failed to change the channel to private"),
  });

  const leaveMutation = useLeaveChannel(channelId, {
    onLeft: () => navigate(organizationId ? `/organizations/${organizationId}` : "/"),
    onError: handleMutationError,
  });

  // "Close conversation" on this DM: it leaves the sidebar and the page
  // goes home, as Leave does
  const closeConversationMutation = useCloseConversation({
    onClosed: () => navigate(organizationId ? `/organizations/${organizationId}` : "/"),
    onError: handleMutationError,
  });

  // Joining from the preview: the refetched channel has the membership, so
  // the composer and the member actions replace the Join bar in place
  const joinMutation = useMutation({
    mutationFn: () => channelsService.join(channelId),
    onSuccess: async () => {
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      await queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      toast.success(`You joined #${channel?.name}`);
    },
    onError: handleMutationError("Failed to join channel"),
  });

  const archiveMutation = useMutation({
    mutationFn: () => channelsService.archive(channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["directMessages", currentOrganization?.id],
      });
      toast.success("Channel archived successfully");
      setShowChoiceDialog(false);
      setShowArchiveDialog(false);
      navigate(organizationId ? `/organizations/${organizationId}` : "/");
    },
    onError: handleMutationError("Failed to archive channel"),
  });

  const deleteMutation = useMutation({
    mutationFn: () => channelsService.delete(channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["directMessages", currentOrganization?.id],
      });
      toast.success("Channel deleted successfully");
      setShowDeleteConfirmDialog(false);
      navigate(organizationId ? `/organizations/${organizationId}` : "/");
    },
    onError: handleMutationError("Failed to delete channel"),
  });

  // Marks the channel read once its read state from before has been kept
  // for the "New messages" divider
  const readMarker = useReadMarker(
    channelId,
    loadedChannel,
    channelUpdatedAt,
    markAsRead
  );

  // "Mark unread" holds the channel's reads while the user stays on it;
  // opening it again marks it read as usual
  useEffect(
    () => () => releaseUnreadHold(channelId),
    [channelId, releaseUnreadHold]
  );

  // Mod+Shift+I opens or closes the details, as the header's name; Mod+.
  // closes them, or else the thread does (ThreadPanel)
  usePaneShortcuts(
    {
      toggleDetails: channel
        ? () => setDetailsTab((tab) => (tab === null ? "about" : null))
        : undefined,
      closePane: detailsTab !== null ? () => setDetailsTab(null) : undefined,
    },
    CHANNEL_DETAILS_SELECTOR
  );

  // Header actions for members only, left out of a preview
  const memberOnly = <T,>(action: T) => (previewing ? undefined : action);

  // Also while going to the channel's own organization
  if ((isLoading && !channel) || otherOrganizationPath) {
    return <LoadingSpinner text="Loading channel..." fullScreen />;
  }

  if (!channel) {
    const homePath = organizationId ? `/organizations/${organizationId}` : "/";
    const loadFailed = !!channelError && !channelNotFound;

    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="text-center max-w-md">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">
            {loadFailed ? "Couldn't load this channel" : "Channel not found"}
          </h1>
          <p className="text-gray-600 mb-6">
            {loadFailed
              ? "Check your connection and try again."
              : "It may have been deleted, or it's private and you're not a member."}
          </p>
          <div className="flex gap-2 justify-center">
            {loadFailed && (
              <Button variant="outline" onClick={() => refetchChannel()}>
                Try again
              </Button>
            )}
            <Button onClick={() => navigate(homePath)}>Back to home</Button>
          </div>
        </div>
      </div>
    );
  }

  // Shared by the header and the channel details
  const channelActions = {
    onSetNotificationLevel: memberOnly((level: NotificationLevel) =>
      notificationLevelMutation.mutate(level)
    ),
    notificationLevel,
    onLeave: memberOnly(() =>
      leaveNeedsConfirmation(channel)
        ? setShowLeaveDialog(true)
        : leaveMutation.mutate()
    ),
    onCloseConversation: isDirectMessage
      ? memberOnly(() => closeConversationMutation.mutate(channelId))
      : undefined,
    onRename: canRename ? () => setShowRenameDialog(true) : undefined,
    onEditTopic: canEditTopic ? () => setShowTopicDialog(true) : undefined,
    onAddBookmark:
      channel.archived || previewing
        ? undefined
        : () => setBookmarkDialog({ bookmark: null }),
    onEditBookmark:
      channel.archived || previewing
        ? undefined
        : (bookmark: ChannelBookmark) => setBookmarkDialog({ bookmark }),
    onToggleOnlyOwnersCanPost:
      canSetPostingRestriction && !previewing
        ? () => postingRestrictionMutation.mutate(!channel.only_owners_can_post)
        : undefined,
    onToggleJoinLeaveMessages:
      channel.can_set_join_leave_messages && !previewing
        ? () =>
            joinLeaveMessagesMutation.mutate(
              channel.join_leave_messages_enabled === false
            )
        : undefined,
    onMakePrivate:
      channel.can_make_private && !previewing
        ? () => setShowMakePrivateDialog(true)
        : undefined,
    onConvertToChannel: channel.can_convert_to_channel
      ? () => setShowConvertDialog(true)
      : undefined,
    onToggleStar: memberOnly(() => starChannel(channelId, !isStarred)),
    isStarred,
  };

  // The Rename dialog's success, and /rename's
  const applyRename = (renamed: Channel) => {
    queryClient.setQueryData<typeof channelData>(
      ["channel", channelId],
      (current) =>
        current && {
          ...current,
          channel: { ...current.channel, name: renamed.name },
        }
    );
    queryClient.invalidateQueries({
      queryKey: ["channels", currentOrganization?.id],
    });
    setShowRenameDialog(false);
    toast.success(`Channel renamed to ${renamed.name}`);
  };

  // The composer's /mute, /leave, /archive, /invite, /rename, /remove,
  // /search and /invite_people: the menus' own actions and confirmations
  const slashChannelActions: SlashChannelActions = {
    setMuted: (muted) =>
      channelActions.onSetNotificationLevel?.(muted ? "muted" : "all"),
    leave: isDirectMessage
      ? channelActions.onCloseConversation
      : channelActions.onLeave,
    archive:
      canDelete && !channel.archived
        ? () => setShowArchiveDialog(true)
        : undefined,
    canAddPeople,
    // A phone has no sidebar search: its full-screen one
    search: isDesktop ? openMessageSearch : setSearchOverlayQuery,
    channelName: channel.name,
    openRename: canRename ? () => setShowRenameDialog(true) : undefined,
    onRenamed: applyRename,
    // Unknown while the channel loads from its sidebar entry: the server
    // decides then
    removeMember:
      channel.can_remove_members !== false && !isDirectMessage && !previewing
        ? setRemovingMember
        : undefined,
    // The invite form on Settings → Members, its email field focused
    openInvitePeople:
      isOwner && currentOrganization
        ? () =>
            navigate(`/organizations/${currentOrganization.id}/settings/members`, {
              state: { invitePeople: true },
            })
        : undefined,
  };

  return (
    <ChannelMentionKeywordsContext.Provider
      value={channel.kind !== "direct_message"}
    >
      <ChannelPreviewContext.Provider value={previewing}>
        <div id={CHANNEL_COLUMN_ID} className="h-full flex flex-col bg-white">
          {/* Only a revoked bot's DM is archived: read-only for good */}
          {channel.archived && channel.kind === "direct_message" && (
            <div className="bg-yellow-50 border-b border-yellow-200 px-4 py-3 flex items-center gap-2 shrink-0">
              <span className="text-sm text-yellow-800">
                This conversation is read-only: the bot was revoked
              </span>
            </div>
          )}
          {channel.archived && channel.kind !== "direct_message" && (
            <div className="bg-yellow-50 border-b border-yellow-200 px-4 py-3 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-yellow-600">📦</span>
                <span className="text-sm text-yellow-800">
                  This channel was archived
                </span>
              </div>
              <button
                onClick={() => unarchiveMutation.mutate()}
                disabled={unarchiveMutation.isPending}
                className="text-sm font-medium text-yellow-800 hover:text-yellow-900 underline disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {unarchiveMutation.isPending ? "Unarchiving..." : "Undo"}
              </button>
            </div>
          )}
          <Header
            channel={channel}
            onEditTopic={channelActions.onEditTopic}
            onShowDetails={() => setDetailsTab("about")}
            onSearch={() =>
              setSearchOverlayQuery(searchInConversationQuery(channel))
            }
            onBack={() => {
              navigate(organizationId ? `/organizations/${organizationId}` : "/");
            }}
            tabs={
              hasDocs &&
              isDesktop && (
                <ChannelViewTabs view={view} onChange={showView} inHeader />
              )
            }
          />
          <ConnectionBar />
          <ChannelDetailsDialog
            channel={channel}
            tab={detailsTab}
            onTabChange={setDetailsTab}
            onClose={() => setDetailsTab(null)}
            previewing={previewing}
            {...channelActions}
            onDelete={canDelete ? () => setShowChoiceDialog(true) : undefined}
            onAddPeople={canAddPeople ? openAddPeople : undefined}
            // A computer's only: a phone has the header's Search
            onSearchInChannel={
              channel.kind === "direct_message"
                ? undefined
                : () => openMessageSearch(searchInChannelQuery(channel.name))
            }
            canRemoveMembers={!!channel.can_remove_members}
            canEditManagers={!!channel.can_edit_managers && !channel.archived}
          />
          {/* A phone's tabs get a row of their own under the header */}
          {hasDocs && !isDesktop && (
            <ChannelViewTabs view={view} onChange={showView} />
          )}
          {/* A phone's bookmarks are in the channel details instead: its
              bar has only "N Pinned" */}
          {isDesktop ? (
            <ChannelBookmarksBar
              channelId={channelId}
              readOnly={channel.archived || previewing}
              onAdd={() => setBookmarkDialog({ bookmark: null })}
              onEdit={(bookmark) => setBookmarkDialog({ bookmark })}
            />
          ) : (
            <ChannelBookmarksBar channelId={channelId} pinsOnly />
          )}
          <ChannelBookmarkDialog
            isOpen={!!bookmarkDialog}
            onClose={() => setBookmarkDialog(null)}
            channelId={channelId}
            bookmark={bookmarkDialog?.bookmark}
            onNotFound={(error) => reportChannelNotFound(error, channelId)}
            onSaved={() => {
              const editing = !!bookmarkDialog?.bookmark;
              setBookmarkDialog(null);
              queryClient.invalidateQueries({
                queryKey: channelBookmarksQueryKey(channelId),
              });
              toast.success(editing ? "Bookmark updated" : "Bookmark added");
            }}
          />
          <ChannelMembersDialog
            isOpen={showMembersDialog}
            onClose={() => setShowMembersDialog(false)}
            channelId={channelId}
            onAddPeople={canAddPeople ? openAddPeople : undefined}
            channelName={channel.name}
            canRemoveMembers={!!channel.can_remove_members}
            canEditManagers={!!channel.can_edit_managers && !channel.archived}
            managers={channel.managers}
          />
          <RemoveChannelMemberDialog
            channelId={channelId}
            channelName={channel.name}
            person={removingMember}
            onClose={() => setRemovingMember(null)}
          />
          {/* Only mounted where renaming is allowed: a DM has no name to edit */}
          {canRename && (
            <RenameChannelDialog
              isOpen={showRenameDialog}
              onClose={() => setShowRenameDialog(false)}
              channelId={channelId}
              currentName={channel.name}
              onNotFound={(error) => reportChannelNotFound(error, channelId)}
              onRenamed={applyRename}
            />
          )}
          {canEditTopic && (
            <ChannelTopicDialog
              isOpen={showTopicDialog}
              onClose={() => setShowTopicDialog(false)}
              channelId={channelId}
              currentTopic={channel.description ?? ""}
              onNotFound={(error) => reportChannelNotFound(error, channelId)}
              onSaved={(saved) => {
                applyTopic(saved);
                setShowTopicDialog(false);
                toast.success(
                  saved.description ? "Topic updated" : "Topic removed"
                );
              }}
            />
          )}
          <AddPeopleToChannelDialog
            showAddMembersDialog={showAddPeopleDialog}
            setShowAddMembersDialog={setShowAddPeopleDialog}
            createdChannelId={channelId}
            currentOrganizationId={currentOrganization?.id}
            existingMemberIds={[
              ...channelMembers.map((m) => m.id),
              ...(user ? [user.id] : []),
            ]}
            onMembersAdded={() => {
              queryClient.invalidateQueries({
                queryKey: ["channelMembers", channelId],
              });
              toast.success("People added to the channel");
              setShowMembersDialog(true);
            }}
          />
          <DeleteChannelChoiceDialog
            isOpen={showChoiceDialog}
            onClose={() => setShowChoiceDialog(false)}
            onArchive={() => archiveMutation.mutate()}
            onDelete={() => {
              setShowChoiceDialog(false);
              setShowDeleteConfirmDialog(true);
            }}
            channelName={channel.name}
            isArchiving={archiveMutation.isPending}
          />
          <ArchiveChannelDialog
            channelName={showArchiveDialog ? channel.name : null}
            onClose={() => setShowArchiveDialog(false)}
            onConfirm={() => archiveMutation.mutate()}
            isArchiving={archiveMutation.isPending}
          />
          <DeleteChannelConfirmDialog
            isOpen={showDeleteConfirmDialog}
            onClose={() => setShowDeleteConfirmDialog(false)}
            onConfirm={() => deleteMutation.mutate()}
            onBack={() => {
              setShowDeleteConfirmDialog(false);
              setShowChoiceDialog(true);
            }}
            channelName={channel.name}
            isDeleting={deleteMutation.isPending}
          />
          <LeaveChannelDialog
            channel={showLeaveDialog ? channel : null}
            onClose={() => setShowLeaveDialog(false)}
            // Open until the page goes home; closed again if it failed
            onConfirm={() =>
              leaveMutation.mutate(undefined, {
                onError: () => setShowLeaveDialog(false),
              })
            }
            isLeaving={leaveMutation.isPending}
          />
          {channel.can_convert_to_channel && (
            <ConvertToChannelDialog
              isOpen={showConvertDialog}
              onClose={() => setShowConvertDialog(false)}
              channelId={channelId}
              members={channel.members ?? []}
              onNotFound={(error) => reportChannelNotFound(error, channelId)}
              // The same page, now a channel: the channel_converted push
              // refetches it and moves it in the sidebar, here as for
              // everyone in it
              onConverted={(converted) => {
                setShowConvertDialog(false);
                queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
                queryClient.invalidateQueries({
                  queryKey: ["channels", currentOrganization?.id],
                });
                queryClient.invalidateQueries({
                  queryKey: ["directMessages", currentOrganization?.id],
                });
                toast.success(`Converted to #${converted.name}`);
              }}
            />
          )}
          <MakeChannelPrivateDialog
            isOpen={showMakePrivateDialog}
            onClose={() => setShowMakePrivateDialog(false)}
            onConfirm={() => makePrivateMutation.mutate()}
            channelName={channel.name}
            isSaving={makePrivateMutation.isPending}
          />
          {view === "docs" && (
            <div
              role="tabpanel"
              id={channelViewPanelId("docs")}
              aria-labelledby={channelViewTabId("docs")}
              className="flex-1 min-h-0 flex flex-col"
            >
              <ChannelDocsPanel
                channelId={channelId}
                organizationId={channel.organization_id}
                openDocumentId={openDocumentId}
                openThreadId={openCommentThreadId}
                onOpenDocument={openDocument}
                createRequested={newDocumentRequested}
                onCreateRequestHandled={() => setNewDocumentRequested(false)}
                readOnly={channel.archived || previewing}
                readOnlyNote={
                  channel.archived
                    ? "This channel is archived, so its docs can't be edited."
                    : previewing
                      ? "Join the channel to edit its docs."
                      : undefined
                }
              />
            </div>
          )}
          {/* Kept mounted behind the Docs tab, so the list keeps its place */}
          <div
            {...(hasDocs && {
              role: "tabpanel",
              id: channelViewPanelId("messages"),
              "aria-labelledby": channelViewTabId("messages"),
            })}
            className={view === "docs" ? "hidden" : "contents"}
          >
            <UnresolvedMentionsPlaceContext.Provider
              value={
                channel.kind === "direct_message"
                  ? "this conversation"
                  : `#${channel.name}`
              }
            >
              <MessageList
                ref={messageListRef}
                channelId={channelId}
                currentUserId={user?.id}
                threadRootId={threadRootId}
                linkedMessageId={linkedMessageId}
                ariaLabel={messageListLabel(channel)}
                threadChannelLabel={threadChannelLabel(channel)}
                alsoSendLabel={
                  postingRestricted ? undefined : alsoSendLabel(channel)
                }
                // Archived channels and Parletto's DM refuse replies, like the composer
                repliesClosedNote={
                  systemDm
                    ? SYSTEM_DM_NOTE
                    : !channel.archived
                      ? undefined
                      : channel.kind === "direct_message"
                        ? "This conversation is read-only: the bot was revoked."
                        : "This channel is archived, so the thread takes no new replies."
                }
                onSearchFromThread={() =>
                  setSearchOverlayQuery(searchInConversationQuery(channel))
                }
                lastReadAt={readMarker.lastReadAt}
                // The list waits for the read state, as the channel may still be
                // loading; if that fails, or waits for the network (opened
                // offline, PCORE-879), it opens on the newest messages
                readStateReady={
                  readMarker.ready ||
                  (!!channelError && !channelNotFound) ||
                  channelFetchStatus === "paused"
                }
                // DMs keep the plain empty state
                intro={
                  channel.kind === "direct_message" ? undefined : (
                    <ChannelIntro
                      channel={channel}
                      onAddPeople={canAddPeople ? openAddPeople : undefined}
                      onEditDescription={
                        canEditTopic ? () => setShowTopicDialog(true) : undefined
                      }
                    />
                  )
                }
                // Replace the message link in history, so a reload or a copied
                // address stays on the newest messages
                onJumpToLatest={() =>
                  setSearchParams(
                    (current) => {
                      const params = new URLSearchParams(current);
                      params.delete(MESSAGE_LINK_PARAM);
                      return params;
                    },
                    { replace: true }
                  )
                }
              />
            </UnresolvedMentionsPlaceContext.Provider>
            {previewing ? (
              <div
                role="region"
                aria-label="Join channel"
                className="border-t border-gray-200 px-4 py-4 flex flex-wrap items-center justify-center gap-3 shrink-0"
              >
                <span className="text-sm text-gray-600">
                  You're previewing this channel. Join it to post, reply and react.
                </span>
                <Button
                  onClick={() => joinMutation.mutate()}
                  disabled={joinMutation.isPending}
                >
                  {joinMutation.isPending ? "Joining..." : "Join channel"}
                </Button>
              </div>
            ) : systemDm ? (
              <div
                role="status"
                className="border-t border-gray-200 px-4 py-4 text-center text-sm text-gray-600 shrink-0"
              >
                {SYSTEM_DM_NOTE}
              </div>
            ) : postingRestricted ? (
              <div
                role="status"
                className="border-t border-gray-200 px-4 py-4 text-center text-sm text-gray-600 shrink-0"
              >
                Only organization owners can post in this channel
              </div>
            ) : (
              <MessageForm
                channelId={channelId}
                organizationId={channel.organization_id}
                userId={user?.id}
                channelArchived={channel.archived}
                ariaLabel={composerLabel(channel)}
                isDirectMessage={channel.kind === "direct_message"}
                canEditTopic={canEditTopic}
                onTopicChanged={applyTopic}
                slashChannelActions={slashChannelActions}
                onNewDocument={hasDocs ? newDocument : undefined}
                onMessageSent={() => {
                  // Refresh messages or scroll to bottom
                }}
                onEditLast={() =>
                  messageListRef.current?.editLastOwnMessage() ?? false
                }
                onReactLatest={(editor) =>
                  messageListRef.current?.reactToLatestMessage(editor) ?? false
                }
                onFocusMessages={(editor) =>
                  messageListRef.current?.focusLatestMessage(editor) ?? false
                }
              />
            )}
          </div>
          {searchOverlayQuery !== null && (
            <MessageSearchOverlay
              organizationId={channel.organization_id}
              initialQuery={searchOverlayQuery}
              onClose={() => setSearchOverlayQuery(null)}
            />
          )}
        </div>
      </ChannelPreviewContext.Provider>
    </ChannelMentionKeywordsContext.Provider>
  );
};
