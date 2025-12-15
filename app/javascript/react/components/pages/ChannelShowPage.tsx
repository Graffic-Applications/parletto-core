import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { channelsService } from "../../lib/services/channels";
import { organizationsService } from "../../lib/services/organizations";
import { Header } from "../layout/Header";
import { MessageList, MessageListHandle } from "../messages/MessageList";
import { MessageForm } from "../messages/MessageForm";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useNotifications } from "../../contexts/NotificationsContext";
import { DeleteChannelChoiceDialog } from "../modals/DeleteChannelChoiceDialog";
import { DeleteChannelConfirmDialog } from "../modals/DeleteChannelConfirmDialog";

export const ChannelShowPage: React.FC = () => {
  const { id, rootId } = useParams<{ id: string; rootId?: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const { markAsRead } = useNotifications();
  const queryClient = useQueryClient();
  const channelId = id ? parseInt(id, 10) : 0;
  const threadRootId = rootId ? parseInt(rootId, 10) : undefined;
  const messageListRef = useRef<MessageListHandle | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [showChoiceDialog, setShowChoiceDialog] = useState(false);
  const [showDeleteConfirmDialog, setShowDeleteConfirmDialog] = useState(false);

  const { data: channelData, isLoading } = useQuery({
    queryKey: ["channel", channelId],
    queryFn: () => channelsService.show(channelId),
    enabled: !!channelId,
  });

  const channel = channelData?.channel;
  const isMuted = channel?.membership?.muted ?? false;

  // Check if user is organization owner
  useEffect(() => {
    const checkOwnership = async () => {
      if (!currentOrganization) {
        setIsOwner(false);
        return;
      }

      try {
        const response = await organizationsService.show(
          currentOrganization.id
        );
        setIsOwner(response.organization.user_role === "owner");
      } catch (error) {
        console.error("Failed to check ownership:", error);
        setIsOwner(false);
      }
    };

    checkOwnership();
  }, [currentOrganization]);

  // Determine if user can delete channel
  // User can delete if they're an owner and channel is not "General"
  // Note: We could also check if user is the creator, but created_by_id is not in the API response
  const canDelete = channel ? channel.name !== "General" && isOwner : false;

  const unarchiveMutation = useMutation({
    mutationFn: () => channelsService.unarchive(channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      queryClient.invalidateQueries({ queryKey: ["channels"] });
      toast.success("Channel unarchived successfully");
    },
    onError: (error: any) => {
      const errorMessage = error.message || "Failed to unarchive channel";
      toast.error(errorMessage);
    },
  });

  const toggleMuteMutation = useMutation({
    mutationFn: () => channelsService.toggleMute(channelId),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      queryClient.invalidateQueries({ queryKey: ["channels"] });
      toast.success(data.muted ? "Channel muted" : "Channel unmuted");
    },
    onError: (error: any) => {
      const errorMessage = error.message || "Failed to toggle mute";
      toast.error(errorMessage);
    },
  });

  const leaveMutation = useMutation({
    mutationFn: () => channelsService.leave(channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channels"] });
      toast.success("You have left the channel");
      navigate("/");
    },
    onError: (error: any) => {
      const errorMessage = error.message || "Failed to leave channel";
      toast.error(errorMessage);
    },
  });

  const archiveMutation = useMutation({
    mutationFn: () => channelsService.archive(channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channel", channelId] });
      queryClient.invalidateQueries({ queryKey: ["channels"] });
      toast.success("Channel archived successfully");
      setShowChoiceDialog(false);
      navigate("/");
    },
    onError: (error: any) => {
      const errorMessage = error.message || "Failed to archive channel";
      toast.error(errorMessage);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => channelsService.delete(channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channels"] });
      toast.success("Channel deleted successfully");
      setShowDeleteConfirmDialog(false);
      navigate("/");
    },
    onError: (error: any) => {
      const errorMessage = error.message || "Failed to delete channel";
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
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-gray-600">Loading channel...</div>
      </div>
    );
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
