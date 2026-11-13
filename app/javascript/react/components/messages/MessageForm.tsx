import React, { useEffect, useRef, useState } from "react";
import { BarChart3, Clock } from "lucide-react";
import { toast } from "sonner";
import { TrixEditor } from "../editor";
import api from "../../lib/api";
import { reportChannelNotFound } from "../../lib/utils/channelAccess";
import { useMessageSubmission } from "../../lib/hooks/useMessageSubmission";
import { draftKey, useDraft } from "../../lib/hooks/useDraft";
import { useTypingIndicator } from "../../lib/hooks/useTypingIndicator";
import { useEditLastOnArrowUp } from "../../lib/hooks/useEditLastOnArrowUp";
import { useFocusComposerOnOpen } from "../../lib/hooks/useFocusComposerOnOpen";
import { useSlashCommands } from "../../lib/hooks/useSlashCommands";
import type { Channel } from "../../types";
import { TypingIndicator } from "./TypingIndicator";
import { CreatePollDialog } from "../dialogs/CreatePollDialog";
import { ScheduledMessagesDialog } from "../dialogs/ScheduledMessagesDialog";
import { SendLaterMenu } from "./SendLaterMenu";
import { useScheduledMessages } from "../../lib/hooks/useScheduledMessages";
import { scheduledMessagesService } from "../../lib/services/scheduledMessages";
import { formatReminderTime } from "../../lib/utils/reminderPresets";

// How long a press on the phone send button opens "Send later" instead
const SEND_LATER_LONG_PRESS_MS = 500;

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
  /** Slash commands (PCORE-224): /topic is refused in DMs */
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
  const { scheduled, refresh: refreshScheduled } = useScheduledMessages(
    channelId,
    !channelArchived,
  );

  const { clearDraft } = useDraft(
    channelArchived || !userId
      ? null
      : draftKey(userId, organizationId, "channel", channelId),
    formRef,
  );

  useEditLastOnArrowUp(formRef, channelArchived ? undefined : onEditLast);

  // After useDraft, so a restored draft is in place first
  useFocusComposerOnOpen(formRef, channelId, !channelArchived);

  const typingUsers = useTypingIndicator({
    channelId,
    containerRef: formRef,
    enabled: !channelArchived,
  });

  const slashCommands = useSlashCommands({
    channelId,
    isDirectMessage,
    canEditTopic,
    onTopicChanged,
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

  // "Send later" (PCORE-219): the composer's content is scheduled instead of
  // sent, and the composer clears as for a send
  const scheduleForm = (at: Date) =>
    submitForm({
      onSubmit: async (content) => {
        await scheduledMessagesService.create(channelId, content, at);
        return { success: true };
      },
      onSuccess: () => {
        clearDraft();
        toast.success(`Scheduled for ${formatReminderTime(at)}`);
        refreshScheduled();
      },
    });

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
    submitForm();
  };

  // Construct URLs
  const uploadUrl = `/organizations/${organizationId}/files`;
  const deleteUrl = `/organizations/${organizationId}/files/__BLOB_ID__`;
  const maxFileSize = 5 * 1024 * 1024; // 5MB in bytes
  const maxFileSizeMB = 5;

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
      <TypingIndicator users={typingUsers} />
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="transition-transform duration-150 ease-out"
      >
        {/* Create poll and Send later sit in the editor's toolbar row, before
            the send button, sized like the formatting buttons (PCORE-332) */}
        <TrixEditor
          inputId={`message_content_${channelId}`}
          inputName="message[content]"
          placeholder="Type a message…"
          ariaLabel={ariaLabel}
          channelId={channelId}
          disabled={channelArchived}
          uploadUrl={uploadUrl}
          deleteUrl={deleteUrl}
          maxFileSizeBytes={maxFileSize}
          maxFileSizeMB={maxFileSizeMB}
          showSendButton
          onSubmit={() => submitForm()}
          slashCommands={slashCommands.commands}
          className="chat-trix-editor"
          toolbarActions={
            channelArchived ? undefined : (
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
                  onSchedule={scheduleForm}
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
