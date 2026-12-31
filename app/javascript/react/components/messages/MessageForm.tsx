import React, { useRef, useState } from "react";
import { BarChart3 } from "lucide-react";
import { TrixEditor } from "../editor";
import {
  pendingConversation,
  queuePendingMessage,
} from "../../lib/pendingMessages";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import { useMessageSubmission } from "../../lib/hooks/useMessageSubmission";
import { draftKey, useDraft } from "../../lib/hooks/useDraft";
import { useTypingIndicator } from "../../lib/hooks/useTypingIndicator";
import { useEditLastOnArrowUp } from "../../lib/hooks/useEditLastOnArrowUp";
import { useReactToLatestShortcut } from "../../lib/hooks/useReactToLatestShortcut";
import { useFocusMessagesShortcut } from "../../lib/hooks/useFocusMessagesShortcut";
import { useFocusComposerOnOpen } from "../../lib/hooks/useFocusComposerOnOpen";
import { useSharedItemsInComposer } from "../../lib/hooks/useSharedItemsInComposer";
import {
  useSlashCommands,
  type SlashChannelActions,
} from "../../lib/hooks/useSlashCommands";
import {
  composerKey,
  useComposerEdit,
} from "../../lib/hooks/useComposerEdit";
import type { Channel } from "../../types";
import { TypingIndicator } from "./TypingIndicator";
import { ComposerEditBar } from "./ComposerEditBar";
import { CreatePollDialog } from "../dialogs/CreatePollDialog";
import { ScheduledMessagesDialog } from "../dialogs/ScheduledMessagesDialog";
import { SendLaterMenu } from "./SendLaterMenu";
import { SlashRemindDialog } from "./SlashRemindDialog";
import { RemindersListDialog } from "./RemindersListDialog";
import { ScheduledCountBar, ScheduledForChip } from "./ScheduledNotices";
import { useSendLater } from "../../lib/hooks/useSendLater";
import { useBroadcastConfirm } from "../../lib/hooks/useBroadcastConfirm";

interface MessageFormProps {
  channelId: number;
  organizationId: number;
  /** The signed-in user, whose draft this is; no drafts without one */
  userId?: number;
  channelArchived?: boolean;
  /** Accessible name for the editor, e.g. "Message #General". */
  ariaLabel?: string;
  onMessageSent?: () => void;
  /** ArrowUp in the empty composer: edit your last message, true if one opened */
  onEditLast?: () => boolean;
  /** Cmd/Ctrl+Shift+\: react to the newest message, true if the picker opened */
  onReactLatest?: (editor: HTMLElement) => boolean;
  /** Shift+Tab: focus the newest message, true if there was one */
  onFocusMessages?: (editor: HTMLElement) => boolean;
  /** Slash commands: /topic is refused in DMs */
  isDirectMessage?: boolean;
  /** /topic is offered and allowed */
  canEditTopic?: boolean;
  onTopicChanged?: (channel: Channel) => void;
  /** The channel page's actions for /mute, /leave, /archive, /invite, /search */
  slashChannelActions?: SlashChannelActions;
  /** The attach menu's Create → Document; not offered without it */
  onNewDocument?: () => void;
}

export const MessageForm: React.FC<MessageFormProps> = ({
  channelId,
  organizationId,
  userId,
  channelArchived = false,
  ariaLabel = "Message",
  onMessageSent,
  onEditLast,
  onReactLatest,
  onFocusMessages,
  isDirectMessage = false,
  canEditTopic = false,
  onTopicChanged,
  slashChannelActions,
  onNewDocument,
}) => {
  const formRef = useRef<HTMLFormElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [pollDialogOpen, setPollDialogOpen] = useState(false);

  // On a phone, Edit on a message loads it in here (PCORE-764)
  const { editing, saveEdit, cancelEdit } = useComposerEdit({
    key: channelArchived ? null : composerKey("channel", channelId),
    channelId,
    formRef,
  });

  // Paused while a message is being edited
  const { clearDraft } = useDraft(
    channelArchived || !userId || editing
      ? null
      : draftKey(userId, organizationId, "channel", channelId),
    formRef,
  );

  useEditLastOnArrowUp(formRef, channelArchived ? undefined : onEditLast);
  useReactToLatestShortcut(
    formRef,
    channelArchived ? undefined : onReactLatest
  );
  // Reading an archived channel's messages is still fine
  useFocusMessagesShortcut(formRef, onFocusMessages);

  // What another app shared, picked for this conversation (PCORE-688)
  useSharedItemsInComposer(formRef, channelId, !channelArchived);

  // After useDraft, so a restored draft is in place first
  useFocusComposerOnOpen(formRef, channelId, !channelArchived);

  const typingUsers = useTypingIndicator({
    channelId,
    containerRef: formRef,
    enabled: !channelArchived && !editing,
  });

  const slashCommands = useSlashCommands({
    channelId,
    organizationId,
    isDirectMessage,
    canEditTopic,
    onTopicChanged,
    enabled: !channelArchived,
    channelActions: slashChannelActions,
  });

  // "Notify N people?" before @channel or @here in a big channel
  const broadcast = useBroadcastConfirm(channelId, userId);

  const { submitForm } = useMessageSubmission({
    formRef,
    enabled: !channelArchived,
    intercept: slashCommands.intercept,
    confirmSend: broadcast.confirm,
    // Shown in the list as "Sending…" at once and retried on a bad
    // connection, instead of bouncing back into the composer (PCORE-874)
    queue: (content) =>
      queuePendingMessage({
        conversation: pendingConversation("channel", channelId),
        content,
        target: { channelId },
        onRejected: (error) => reportChannelNotFound(error, channelId),
      }),
    onSuccess: () => {
      clearDraft();
      onMessageSent?.();
    },
    // Send later
    onError: (error) => reportChannelNotFound(error, channelId),
  });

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
    enabled: !channelArchived,
    submitForm,
    clearDraft,
  });

  // Enter and the send button
  const send = () =>
    editing
      ? saveEdit(submitForm)
      : scheduledAt
        ? scheduleForm(scheduledAt)
        : submitForm();

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    send();
  };

  // Construct URLs
  const uploadUrl = `/organizations/${organizationId}/files`;
  const deleteUrl = `/organizations/${organizationId}/files/__BLOB_ID__`;

  return (
    <div
      ref={containerRef}
      className="relative bg-white border-t border-gray-200 shrink-0"
    >
      <ScheduledCountBar
        count={scheduled.length}
        onOpen={() => setScheduledDialogOpen(true)}
      />
      {scheduledAt && !channelArchived && !editing && (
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
        data-composer
        onSubmit={handleSubmit}
        className="transition-transform duration-150 ease-out"
      >
        {/* Create poll and Send later sit in the editor's toolbar row, before
            the send button, sized like the formatting buttons */}
        <TrixEditor
          inputId={`message_content_${channelId}`}
          inputName="message[content]"
          placeholder="Type a message…"
          ariaLabel={ariaLabel}
          channelId={channelId}
          disabled={channelArchived}
          uploadUrl={uploadUrl}
          deleteUrl={deleteUrl}
          showSendButton
          onSubmit={send}
          voiceClips={!editing}
          videoClips={!editing}
          slashCommands={slashCommands.commands}
          className="chat-trix-editor"
          // The attach menu's Create group, the same dialogs as the poll
          // button, /remind and the Docs tab's New document (PCORE-913)
          createActions={
            channelArchived || editing
              ? undefined
              : {
                  poll: () => setPollDialogOpen(true),
                  remind: slashCommands.openReminder,
                  document: onNewDocument,
                }
          }
          toolbarActions={
            channelArchived || editing ? undefined : (
              <>
                <button
                  type="button"
                  onClick={() => setPollDialogOpen(true)}
                  className="composer-action-button"
                  aria-label="Create poll"
                  title="Create poll"
                >
                  <BarChart3 className="w-4 h-4" />
                </button>
                <SendLaterMenu
                  open={sendLaterOpen}
                  onOpenChange={setSendLaterOpen}
                  at={scheduledAt}
                  onPick={setScheduledAt}
                />
              </>
            )
          }
        />
      </form>
      <CreatePollDialog
        channelId={channelId}
        isOpen={pollDialogOpen}
        onClose={() => setPollDialogOpen(false)}
        onCreated={onMessageSent}
      />
      <ScheduledMessagesDialog
        channelId={channelId}
        organizationId={organizationId}
        scheduled={scheduled}
        isOpen={scheduledDialogOpen}
        onClose={() => setScheduledDialogOpen(false)}
        onChanged={refreshScheduled}
      />
      {broadcast.dialog}
      {/* Mounted while /remind has it open */}
      {slashCommands.reminder && (
        <SlashRemindDialog
          reminder={slashCommands.reminder}
          onClose={slashCommands.closeReminder}
        />
      )}
      {/* Mounted while /remind list has it open */}
      {slashCommands.remindersListOpen && (
        <RemindersListDialog open onClose={slashCommands.closeRemindersList} />
      )}
    </div>
  );
};
