import React, { useEffect, useRef, useState } from "react";
import { BarChart3, Clock, X } from "lucide-react";
import { toast } from "sonner";
import { TrixEditor } from "../editor";
import api from "../../lib/api";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import { useMessageSubmission } from "../../lib/hooks/useMessageSubmission";
import { draftKey, useDraft } from "../../lib/hooks/useDraft";
import { useTypingIndicator } from "../../lib/hooks/useTypingIndicator";
import { useEditLastOnArrowUp } from "../../lib/hooks/useEditLastOnArrowUp";
import { useFocusComposerOnOpen } from "../../lib/hooks/useFocusComposerOnOpen";
import { useSharedItemsInComposer } from "../../lib/hooks/useSharedItemsInComposer";
import { useSlashCommands } from "../../lib/hooks/useSlashCommands";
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
import { useScheduledMessages } from "../../lib/hooks/useScheduledMessages";
import { scheduledMessagesService } from "../../lib/services/scheduledMessages";
import { formatReminderTime } from "../../lib/utils/reminderPresets";
import { setSendButtonScheduled } from "../../lib/utils/trixToolbarIcons";

// How long a press on the phone send button opens "Send later" instead
const SEND_LATER_LONG_PRESS_MS = 500;

// The "Scheduled for ..." toast goes quickly, and on one tap
const SCHEDULED_TOAST_MS = 2000;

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
  /** Slash commands: /topic is refused in DMs */
  isDirectMessage?: boolean;
  /** /topic is offered and allowed */
  canEditTopic?: boolean;
  onTopicChanged?: (channel: Channel) => void;
}

export const MessageForm: React.FC<MessageFormProps> = ({
  channelId,
  organizationId,
  userId,
  channelArchived = false,
  ariaLabel = "Message",
  onMessageSent,
  onEditLast,
  isDirectMessage = false,
  canEditTopic = false,
  onTopicChanged,
}) => {
  const formRef = useRef<HTMLFormElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [pollDialogOpen, setPollDialogOpen] = useState(false);
  const [sendLaterOpen, setSendLaterOpen] = useState(false);
  const [scheduledDialogOpen, setScheduledDialogOpen] = useState(false);
  // Set from "Send later": the next send schedules the message for this
  // time instead of posting it
  const [scheduledAt, setScheduledAt] = useState<Date | null>(null);
  const { scheduled, refresh: refreshScheduled } = useScheduledMessages(
    channelId,
    !channelArchived,
  );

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
    isDirectMessage,
    canEditTopic,
    onTopicChanged,
    enabled: !channelArchived,
  });

  const { submitForm } = useMessageSubmission({
    formRef,
    enabled: !channelArchived,
    intercept: slashCommands.intercept,
    onSubmit: async (content: string) => {
      const formData = new FormData();
      formData.append("message[content]", content);

      // api throws an ApiError carrying the status, so a 404 (no longer a
      // member) can be told apart from other failures
      const data = await api.post<{ success?: boolean; redirect_url?: string }>(
        `/api/v1/channels/${channelId}/messages`,
        formData,
      );
      return {
        success: data.success || false,
        redirect_url: data.redirect_url,
      };
    },
    onSuccess: () => {
      clearDraft();
      onMessageSent?.();
    },
    onError: (error) => reportChannelNotFound(error, channelId),
  });

  // A send time belongs to this channel's composer
  useEffect(() => setScheduledAt(null), [channelId]);

  // While a send time is set, the phone send button reads "Schedule"
  useEffect(() => {
    const sendButton = formRef.current?.querySelector<HTMLButtonElement>(
      "[data-trix-send-button]",
    );
    if (sendButton) setSendButtonScheduled(sendButton, !!scheduledAt);
  }, [scheduledAt]);

  // "Send later": with a send time set, the composer's content is
  // scheduled instead of sent, and the composer clears as for a send
  const scheduleForm = (at: Date) =>
    submitForm({
      onSubmit: async (content) => {
        await scheduledMessagesService.create(channelId, content, at);
        return { success: true };
      },
      onSuccess: () => {
        clearDraft();
        setScheduledAt(null);
        toast.success(`Scheduled for ${formatReminderTime(at)}`, {
          duration: SCHEDULED_TOAST_MS,
          closeButton: true,
        });
        refreshScheduled();
      },
    });

  // Enter and the send button
  const send = () =>
    editing
      ? saveEdit(submitForm)
      : scheduledAt
        ? scheduleForm(scheduledAt)
        : submitForm();

  // On a phone, a long press on the send button opens "Send later". The
  // button is added to the editor toolbar after mount, so listen on the form.
  useEffect(() => {
    const form = formRef.current;
    if (!form || channelArchived) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let longPressed = false;
    const isSendButton = (target: EventTarget | null) =>
      target instanceof Element && !!target.closest("[data-trix-send-button]");
    const cancelTimer = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const onTouchStart = (event: TouchEvent) => {
      if (!isSendButton(event.target)) return;
      // Saving an edit has no "later"
      if ((event.target as Element).closest("[data-editing]")) return;
      longPressed = false;
      cancelTimer();
      timer = setTimeout(() => {
        longPressed = true;
        setSendLaterOpen(true);
      }, SEND_LATER_LONG_PRESS_MS);
    };
    const onTouchEnd = (event: TouchEvent) => {
      cancelTimer();
      // No tap, so no submit, after a long press
      if (longPressed && isSendButton(event.target)) event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      if (longPressed && isSendButton(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
      longPressed = false;
    };
    form.addEventListener("touchstart", onTouchStart, { passive: true });
    form.addEventListener("touchend", onTouchEnd);
    form.addEventListener("touchmove", cancelTimer, { passive: true });
    form.addEventListener("click", onClick, true);
    return () => {
      cancelTimer();
      form.removeEventListener("touchstart", onTouchStart);
      form.removeEventListener("touchend", onTouchEnd);
      form.removeEventListener("touchmove", cancelTimer);
      form.removeEventListener("click", onClick, true);
    };
  }, [channelArchived]);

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
      {scheduled.length > 0 && (
        <button
          type="button"
          onClick={() => setScheduledDialogOpen(true)}
          className="w-full flex items-center gap-2 px-4 py-1.5 text-xs text-gray-600 bg-gray-50 border-b border-gray-200 hover:bg-gray-100 cursor-pointer text-left"
        >
          <Clock className="w-3.5 h-3.5 shrink-0" />
          {scheduled.length === 1
            ? "1 scheduled message"
            : `${scheduled.length} scheduled messages`}
        </button>
      )}
      {scheduledAt && !channelArchived && !editing && (
        <div className="flex items-center gap-1 px-4 pt-2">
          <div className="inline-flex items-center rounded-full bg-gray-100 text-xs text-gray-700">
            <button
              type="button"
              onClick={() => setSendLaterOpen(true)}
              className="flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-l-full hover:bg-gray-200 cursor-pointer"
              title="Change the time"
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              Scheduled for {formatReminderTime(scheduledAt)}
            </button>
            <button
              type="button"
              onClick={() => setScheduledAt(null)}
              className="p-1 pr-2 rounded-r-full hover:bg-gray-200 cursor-pointer"
              aria-label="Clear scheduled time"
              title="Send now instead"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
      <TypingIndicator users={typingUsers} />
      {editing && <ComposerEditBar onCancel={cancelEdit} />}
      <form
        ref={formRef}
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
          slashCommands={slashCommands.commands}
          className="chat-trix-editor"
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
    </div>
  );
};
