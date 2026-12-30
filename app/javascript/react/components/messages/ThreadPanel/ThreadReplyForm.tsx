import React, { useEffect, useRef, useState } from "react";
import { TrixEditor } from "../../editor";
import { messagesService } from "../../../lib/services/messages";
import { reportChannelNotFound } from "../../../lib/utils/channelAccess";
import { Message } from "../../../types";
import { useScrollToBottom } from "../../../lib/utils/scrollUtils";
import { useMessageSubmission } from "../../../lib/hooks/useMessageSubmission";
import { draftKey, useDraft } from "../../../lib/hooks/useDraft";
import { useTypingIndicator } from "../../../lib/hooks/useTypingIndicator";
import { useEditLastOnArrowUp } from "../../../lib/hooks/useEditLastOnArrowUp";
import {
  composerKey,
  useComposerEdit,
} from "../../../lib/hooks/useComposerEdit";
import { TypingIndicator } from "../TypingIndicator";
import { ComposerEditBar } from "../ComposerEditBar";
import { focusPopsKeyboard } from "../../../lib/utils/browser_detection";
import { claimThreadReplyFocus } from "../../../lib/utils/threadReplyFocus";
import { useSendLater } from "../../../lib/hooks/useSendLater";
import { SendLaterMenu } from "../SendLaterMenu";
import { ScheduledCountBar, ScheduledForChip } from "../ScheduledNotices";
import { ScheduledMessagesDialog } from "../../dialogs/ScheduledMessagesDialog";
import {
  onPendingMessageSent,
  pendingConversation,
  queuePendingMessage,
} from "../../../lib/pendingMessages";

interface ThreadReplyFormProps {
  channelId: number;
  rootMessageId: number;
  organizationId: number;
  /** The signed-in user, whose draft this is; no drafts without one */
  userId?: number;
  formRef: React.RefObject<HTMLFormElement | null>;
  repliesContainerRef: React.RefObject<HTMLDivElement | null>;
  onReplyAdded: (message: Message) => void;
  setReplies: React.Dispatch<React.SetStateAction<Message[]>>;
  /** ArrowUp in the empty composer: edit your last reply, true if one opened */
  onEditLast?: () => boolean;
  /** "Also send to #channel": the checkbox's label, none without it */
  alsoSendLabel?: string;
  /**
   * A reply shows as "Sending…" in the replies at once and is retried on a
   * bad connection (PCORE-874). Off where no replies are shown (the Threads
   * page's inline composer): the reply is awaited there, and goes back into
   * the composer if it fails.
   */
  queueSends?: boolean;
}

export const ThreadReplyForm: React.FC<ThreadReplyFormProps> = ({
  channelId,
  rootMessageId,
  organizationId,
  userId,
  formRef,
  repliesContainerRef,
  onReplyAdded,
  setReplies,
  onEditLast,
  alsoSendLabel,
  queueSends = true,
}) => {
  // Ticked, the reply also shows in the channel's timeline. It is cleared
  // after each reply, like Slack's. A ref so the submit reads the latest.
  const [alsoSend, setAlsoSend] = useState(false);
  const alsoSendRef = useRef(false);
  alsoSendRef.current = alsoSend;
  const { scrollDelayed } = useScrollToBottom(repliesContainerRef);
  // Opening a thread puts the caret in its composer, but not on phones and
  // tablets, where focus pops the keyboard over the thread being read,
  // unless it was opened with "Reply in thread"
  const [autoFocus] = useState(
    () => !focusPopsKeyboard() || claimThreadReplyFocus(rootMessageId)
  );
  // On a phone, Edit on a message loads it in here (PCORE-764)
  const { editing, saveEdit, cancelEdit } = useComposerEdit({
    key: composerKey("thread", rootMessageId),
    channelId,
    formRef,
  });
  // Paused while a message is being edited
  const { clearDraft } = useDraft(
    userId && !editing
      ? draftKey(userId, organizationId, "thread", rootMessageId)
      : null,
    formRef,
    channelId
  );
  useEditLastOnArrowUp(formRef, onEditLast);
  const typingUsers = useTypingIndicator({
    channelId,
    threadRootId: rootMessageId,
    containerRef: formRef,
    enabled: !editing,
  });

  // Setup editor shortcuts (Enter to submit) for the reply editor
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;

    const editorEl = form.querySelector("trix-editor") as HTMLElement | null;
    if (!editorEl) return;

    const onKeyDown = (e: KeyboardEvent) => {
      // Submit on Enter (without Shift)
      if (e.key === "Enter" && !e.shiftKey) {
        // Don't submit if mention autocomplete dropdown is open
        const mentionDropdown = document.querySelector(
          '[data-mention-autocomplete-target="dropdown"]'
        );
        const isAutocompleteActive = editorEl.hasAttribute(
          "data-autocomplete-active"
        );
        if (
          (mentionDropdown && !mentionDropdown.classList.contains("hidden")) ||
          isAutocompleteActive
        ) {
          return; // Let mention autocomplete handle the Enter key
        }

        e.preventDefault();
        const formEl = formRef.current;
        if (formEl) {
          formEl.dispatchEvent(
            new Event("submit", { bubbles: true, cancelable: true })
          );
        }
      }
    };

    editorEl.addEventListener("keydown", onKeyDown);
    return () => {
      editorEl.removeEventListener("keydown", onKeyDown);
    };
  }, [formRef]);

  const conversation = pendingConversation("thread", rootMessageId);
  const notFound = (error: unknown) =>
    reportChannelNotFound(
      error,
      channelId,
      "That thread is no longer available."
    );

  // A queued reply the server has: into the replies, unless its broadcast
  // got there first
  const replyAddedRef = useRef(onReplyAdded);
  replyAddedRef.current = onReplyAdded;
  useEffect(() => {
    if (!queueSends) return;
    return onPendingMessageSent(conversation, (message) => {
      setReplies((prev) =>
        prev.some((m) => m.id === message.id) ? prev : [...prev, message]
      );
      scrollDelayed(100);
      replyAddedRef.current(message);
    });
  }, [queueSends, conversation, setReplies, scrollDelayed]);

  const { submitForm } = useMessageSubmission({
    formRef,
    queue: queueSends
      ? (content) => {
          const alsoInChannel = alsoSendRef.current;
          setAlsoSend(false);
          queuePendingMessage({
            conversation,
            content,
            send: async (idempotencyKey, signal) =>
              (
                await messagesService.replies(
                  channelId,
                  rootMessageId,
                  {
                    content,
                    ...(alsoInChannel && { also_in_channel: true }),
                  },
                  { idempotencyKey, signal }
                )
              ).message,
            onRejected: notFound,
          });
          scrollDelayed(100);
        }
      : undefined,
    onSubmit: async (content: string) => {
      const response = await messagesService.replies(channelId, rootMessageId, {
        content,
        ...(alsoSendRef.current && { also_in_channel: true }),
      });

      if (response.success && response.message) {
        // Add reply to list
        setReplies((prev) => {
          // Check if message already exists (might have been added via WebSocket)
          const exists = prev.some((m) => m.id === response.message!.id);
          if (exists) {
            return prev;
          }
          return [...prev, response.message!];
        });

        scrollDelayed(100);
        setAlsoSend(false);
        onReplyAdded(response.message);
      }

      return { success: response.success || false };
    },
    onSuccess: clearDraft,
    onError: notFound,
  });

  // "Send later": the reply is scheduled in this thread, with its "Also
  // send to #channel" (PCORE-804)
  const {
    scheduled,
    refreshScheduled,
    scheduledAt,
    setScheduledAt,
    scheduleForm,
    sendLaterOpen,
    setSendLaterOpen,
    scheduledDialogOpen,
    setScheduledDialogOpen,
  } = useSendLater({
    formRef,
    channelId,
    threadRootId: rootMessageId,
    enabled: true,
    submitForm,
    clearDraft,
    alsoInChannel: () => alsoSendRef.current,
    onScheduled: () => setAlsoSend(false),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await (editing
      ? saveEdit(submitForm)
      : scheduledAt
        ? scheduleForm(scheduledAt)
        : submitForm());
  };

  const uploadUrl = `/organizations/${organizationId}/files`;
  const deleteUrl = `/organizations/${organizationId}/files/__BLOB_ID__`;
  const formAction = `/api/v1/channels/${channelId}/messages/${rootMessageId}/replies`;

  return (
    <div className="relative border-t border-gray-200 p-0 shrink-0">
      <ScheduledCountBar
        count={scheduled.length}
        onOpen={() => setScheduledDialogOpen(true)}
      />
      {scheduledAt && !editing && (
        <ScheduledForChip
          at={scheduledAt}
          onChange={() => setSendLaterOpen(true)}
          onClear={() => setScheduledAt(null)}
        />
      )}
      <TypingIndicator users={typingUsers} />
      {editing && <ComposerEditBar onCancel={cancelEdit} />}
      <form
        ref={formRef}
        action={formAction}
        method="post"
        onSubmit={handleSubmit}
      >
        <TrixEditor
          inputId={`thread_message_content_${rootMessageId}`}
          inputName="message[content]"
          placeholder="Reply in thread"
          ariaLabel="Reply in thread"
          channelId={channelId}
          uploadUrl={uploadUrl}
          deleteUrl={deleteUrl}
          showSendButton
          autoFocus={autoFocus}
          voiceClips={!editing}
          className="chat-trix-editor"
          toolbarActions={
            editing ? undefined : (
              <SendLaterMenu
                open={sendLaterOpen}
                onOpenChange={setSendLaterOpen}
                at={scheduledAt}
                onPick={setScheduledAt}
              />
            )
          }
        />
        {alsoSendLabel && !editing && (
          <label className="flex items-center gap-2 px-3 pb-2 text-xs text-gray-600 cursor-pointer select-none min-h-11 md:min-h-0">
            <input
              type="checkbox"
              checked={alsoSend}
              onChange={(e) => setAlsoSend(e.target.checked)}
              className="accent-parletto-plum cursor-pointer"
              data-testid="also-send-to-channel"
            />
            <span>{alsoSendLabel}</span>
          </label>
        )}
      </form>
      <ScheduledMessagesDialog
        channelId={channelId}
        organizationId={organizationId}
        scheduled={scheduled}
        isOpen={scheduledDialogOpen}
        onClose={() => setScheduledDialogOpen(false)}
        onChanged={refreshScheduled}
      />
    </div>
  );
};
