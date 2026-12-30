import React, { Fragment, RefObject } from "react";
import { Message } from "../../../types";
import { Message as MessageComponent } from "../Message";
import { ReplyCountDividerLine, UnreadDividerLine } from "../UnreadDividerLine";
import { messagesService } from "../../../lib/services/messages";
import { reportChannelNotFound } from "../../../lib/utils/channelAccess";
import { handleApiError } from "../../../lib/utils/errorHandling";
import { Button } from "../../ui";
import { THREAD_LIST_LABEL } from "../../../lib/utils/composerLabel";
import { useLogLive } from "../../../lib/hooks/useLogLive";
import { groupMessages } from "../../../lib/utils/messageGrouping";
import type { ViewerImage } from "../../dialogs/ImageDialog";
import type { PendingMessage } from "../../../lib/pendingMessages";
import { PendingMessageRows } from "../PendingMessageRow";
import { UnresolvedMentionsNotice } from "../UnresolvedMentionsNotice";

interface ThreadRepliesListProps {
  rootMessage: Message;
  replies: Message[];
  channelId: number;
  currentUserId?: number;
  currentUserPhotoUrl?: string;
  organizationId: number;
  repliesContainerRef: RefObject<HTMLDivElement | null>;
  onImageClick: (images: ViewerImage[], index: number) => void;
  onEdit: (messageId: number) => void;
  deleteReply: (messageId: number) => Promise<void>;
  // Shown as a "Load older replies" button while older replies remain
  onLoadOlder?: () => void;
  loadingOlder?: boolean;
  // Replies not deleted before the loaded ones, counted in "N replies"
  olderReplyCount?: number;
  // The "New replies" divider goes before this reply; none when null
  firstNewReplyId?: number | null;
  // Your replies on their way, after the loaded ones (PCORE-874)
  pending?: PendingMessage[];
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
  onLoadOlder,
  loadingOlder = false,
  olderReplyCount = 0,
  firstNewReplyId = null,
  pending = [],
}) => {
  // Opening another thread into the panel swaps the whole log, which is
  // kept quiet like a page of older replies
  const ariaLive = useLogLive(loadingOlder, rootMessage.id);
  // Replies from the same person in a row share one avatar and name
  const grouping = groupMessages(replies, { breakBeforeId: firstNewReplyId });
  // Under the root, as in Slack: where it ends and how long the thread is.
  // Deleted replies' tombstones aren't counted.
  const replyCount =
    olderReplyCount + replies.filter((reply) => !reply.deleted).length;
  return (
    <div
      ref={repliesContainerRef}
      className="flex-1 overflow-y-auto"
      role="log"
      aria-label={THREAD_LIST_LABEL}
      aria-live={ariaLive}
      style={{
        WebkitOverflowScrolling: "touch",
        minHeight: 0,
      }}
    >
      <div
        className={replyCount > 0 ? undefined : "border-b border-gray-100"}
        data-thread-root
      >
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
        <UnresolvedMentionsNotice messageId={rootMessage.id} />
      </div>
      {replyCount > 0 && <ReplyCountDividerLine count={replyCount} />}
      {onLoadOlder && (
        <div className="flex justify-center p-3 border-b border-gray-100">
          <Button
            variant="outline"
            size="sm"
            onClick={onLoadOlder}
            disabled={loadingOlder}
          >
            {loadingOlder ? "Loading..." : "Load older replies"}
          </Button>
        </div>
      )}
      {replies.map((reply, i) => (
        <Fragment key={reply.id}>
          {reply.id === firstNewReplyId && (
            <UnreadDividerLine label="New replies" />
          )}
          <MessageComponent
            message={reply}
            currentUserId={currentUserId}
            currentUserPhotoUrl={currentUserPhotoUrl}
            organizationId={organizationId}
            inThreadPanel={true}
            isContinuation={grouping[i].isContinuation}
            hasContinuation={grouping[i].hasContinuation}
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
          <UnresolvedMentionsNotice messageId={reply.id} />
        </Fragment>
      ))}
      <PendingMessageRows pending={pending} />
    </div>
  );
};
