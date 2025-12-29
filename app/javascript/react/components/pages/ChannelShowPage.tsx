import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { channelsService } from "../../lib/services/channels";
import { Header } from "../layout/Header";
import { MessageList, MessageListHandle } from "../messages/MessageList";
import { MessageForm } from "../messages/MessageForm";
import { useAuth } from "../../contexts/AuthContext";
import { useNotifications } from "../../contexts/NotificationsContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useOrganizationRole, useChannels } from "../../lib/hooks";
import { DeleteChannelChoiceDialog } from "../dialogs/DeleteChannelChoiceDialog";
import { DeleteChannelConfirmDialog } from "../dialogs/DeleteChannelConfirmDialog";
import { LoadingSpinner } from "../ui";

export const ChannelShowPage: React.FC = () => {
  const { id, rootId, organizationId } = useParams<{
    id: string;
    rootId?: string;
    organizationId?: string;
  }>();
  const navigate = useNavigate();
  const { user, issueAssetCookie } = useAuth();
  const { markAsRead } = useNotifications();
  const queryClient = useQueryClient();
  const { data: userRole } = useOrganizationRole();
  const { currentOrganization } = useOrganization();
  const channelId = id ? parseInt(id, 10) : 0;
  const threadRootId = rootId ? parseInt(rootId, 10) : undefined;
  const messageListRef = useRef<MessageListHandle | null>(null);
  const [showChoiceDialog, setShowChoiceDialog] = useState(false);
  const [showDeleteConfirmDialog, setShowDeleteConfirmDialog] = useState(false);

  const { data: channelData, isLoading } = useQuery({
    queryKey: ["channel", channelId],
    queryFn: async () => {
      // Ensure asset cookie is set before loading channel data (which includes messages)
      // This prevents race conditions where images fail to load
      await issueAssetCookie();
      return channelsService.show(channelId);
    },
    enabled: !!channelId,
  });

  const channel = channelData?.channel;
  const isMuted = channel?.membership?.muted ?? false;

  // Get channels list to find General channel
  const { data: channels = [] } = useChannels();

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

  // Determine if user can delete channel
  // User can delete if they're an owner and channel is not "General"
  // Note: We could also check if user is the creator, but created_by_id is not in the API response
  const isOwner = userRole === "owner";
  const canDelete = channel ? channel.name !== "General" && isOwner : false;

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
      const maybeError = error as { message?: string };
      const errorMessage = maybeError.message || "Failed to unarchive channel";
      toast.error(errorMessage);
    },
  });

  const toggleMuteMutation = useMutation({
    mutationFn: () => channelsService.toggleMute(channelId),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      toast.success(data.muted ? "Channel muted" : "Channel unmuted");
    },
    onError: (error: unknown) => {
      const maybeError = error as { message?: string };
      const errorMessage = maybeError.message || "Failed to toggle mute";
      toast.error(errorMessage);
    },
  });

  const leaveMutation = useMutation({
    mutationFn: () => channelsService.leave(channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["channels", currentOrganization?.id],
      });
      queryClient.invalidateQueries({
        queryKey: ["directMessages", currentOrganization?.id],
      });
      toast.success("You have left the channel");
      navigate(organizationId ? `/organizations/${organizationId}` : "/");
    },
    onError: (error: unknown) => {
      const maybeError = error as { message?: string };
      const errorMessage = maybeError.message || "Failed to leave channel";
      toast.error(errorMessage);
    },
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
      navigate(organizationId ? `/organizations/${organizationId}` : "/");
    },
    onError: (error: unknown) => {
      const maybeError = error as { message?: string };
      const errorMessage = maybeError.message || "Failed to archive channel";
      toast.error(errorMessage);
    },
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
    onError: (error: unknown) => {
      const maybeError = error as { message?: string };
      const errorMessage = maybeError.message || "Failed to delete channel";
      toast.error(errorMessage);
    },
  });

  useEffect(() => {
    if (channelId) {
      markAsRead(channelId);
    }
  }, [channelId, markAsRead]);

  // Open thread panel if navigating to a thread URL
  useEffect(() => {
    if (threadRootId && messageListRef.current) {
      messageListRef.current.openThread(threadRootId);
    }
  }, [threadRootId]);

  if (isLoading) {
    return <LoadingSpinner text="Loading channel..." fullScreen />;
  }

  if (!channel) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-gray-900 mb-4">
            Channel not found
          </h1>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-white">
      {channel.archived && (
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
        onToggleMute={() => toggleMuteMutation.mutate()}
        onLeave={() => leaveMutation.mutate()}
        onDelete={() => setShowChoiceDialog(true)}
        isMuted={isMuted}
        canDelete={canDelete}
        onBack={() => {
          navigate(organizationId ? `/organizations/${organizationId}` : "/");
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
      <MessageList
        ref={messageListRef}
        channelId={channelId}
        currentUserId={user?.id}
      />
      <MessageForm
        channelId={channelId}
        organizationId={channel.organization_id}
        channelArchived={channel.archived}
        onMessageSent={() => {
          // Refresh messages or scroll to bottom
        }}
      />
    </div>
  );
};
