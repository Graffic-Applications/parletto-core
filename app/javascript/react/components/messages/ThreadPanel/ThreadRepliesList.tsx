import React, { RefObject } from "react";
import { Message } from "../../../types";
import { Message as MessageComponent } from "../Message";
import { messagesService } from "../../../lib/services/messages";
import { reportChannelNotFound } from "../../../lib/utils/channelAccess";
import { handleApiError } from "../../../lib/utils/errorHandling";

interface ThreadRepliesListProps {
  rootMessage: Message;
  replies: Message[];
  channelId: number;
  currentUserId?: number;
  currentUserPhotoUrl?: string;
  organizationId: number;
  repliesContainerRef: RefObject<HTMLDivElement | null>;
  onImageClick: (imageUrl: string) => void;
  onEdit: (messageId: number) => void;
  deleteReply: (messageId: number) => Promise<void>;
}

export const ThreadRepliesList: React.FC<ThreadRepliesListProps> = ({
  rootMessage,
  replies,
  channelId,
  currentUserId,
  currentUserPhotoUrl,
  organizationId,
  repliesContainerRef,
  onImageClick,
  onEdit,
  deleteReply,
}) => {
  return (
    <div
      ref={repliesContainerRef}
      className="flex-1 overflow-y-auto"
      style={{
        WebkitOverflowScrolling: "touch",
        minHeight: 0,
      }}
    >
      <div className="border-b border-gray-100">
        <MessageComponent
          message={rootMessage}
          currentUserId={currentUserId}
          currentUserPhotoUrl={currentUserPhotoUrl}
          organizationId={organizationId}
          isHighlighted={false}
          inThreadPanel={true}
          onImageClick={onImageClick}
          onEdit={onEdit}
          onDelete={async (messageId) => {
            try {
              // Only delete if it's a reply, not the root message
              if (messageId !== rootMessage.id) {
                await deleteReply(messageId);
              } else {
                // For root message, use messagesService directly
                await messagesService.delete(channelId, messageId);
              }
            } catch (error) {
              if (!reportChannelNotFound(error, channelId)) {
                handleApiError(
                  error,
                  "Failed to delete message. Please try again.",
                );
              }
            }
          }}
        />
      </div>
      {replies.map((reply) => (
        <MessageComponent
          key={reply.id}
          message={reply}
          currentUserId={currentUserId}
          currentUserPhotoUrl={currentUserPhotoUrl}
          organizationId={organizationId}
          inThreadPanel={true}
          onImageClick={onImageClick}
          onEdit={onEdit}
          onDelete={async (messageId) => {
            try {
              // Only delete if it's a reply, not the root message
              if (messageId !== rootMessage.id) {
                await deleteReply(messageId);
              } else {
                // For root message, use messagesService directly
                await messagesService.delete(channelId, messageId);
              }
            } catch (error) {
              if (!reportChannelNotFound(error, channelId)) {
                handleApiError(
                  error,
                  "Failed to delete message. Please try again.",
                );
              }
            }
          }}
        />
      ))}
    </div>
  );
};
