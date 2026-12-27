import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { useScheduledMessages } from "./useScheduledMessages";
import type { SubmitOverrides } from "./useMessageSubmission";
import { scheduledMessagesService } from "../services/scheduledMessages";
import { formatReminderTime } from "../utils/reminderPresets";
import { setSendButtonScheduled } from "../utils/trixToolbarIcons";

// How long a press on the phone send button opens "Send later" instead
const SEND_LATER_LONG_PRESS_MS = 500;

// The "Scheduled for ..." toast goes quickly, and on one tap
const SCHEDULED_TOAST_MS = 2000;

interface UseSendLaterOptions {
  formRef: React.RefObject<HTMLFormElement | null>;
  channelId: number;
  // A thread's composer: its replies are scheduled in that thread (PCORE-804)
  threadRootId?: number;
  enabled: boolean;
  submitForm: (overrides?: SubmitOverrides) => Promise<void>;
  clearDraft: () => void;
  // A thread reply's "Also send to #channel", read when it is scheduled
  alsoInChannel?: () => boolean;
  // After one is scheduled, e.g. to untick "Also send"
  onScheduled?: () => void;
}

// "Send later" in a composer, the channel's or a thread's: the send time
// picked from SendLaterMenu, the user's pending ones there, and scheduling
// the composer's content on the next send. On a phone a long press on the
// send button opens the menu.
export function useSendLater({
  formRef,
  channelId,
  threadRootId,
  enabled,
  submitForm,
  clearDraft,
  alsoInChannel,
  onScheduled,
}: UseSendLaterOptions) {
  const [sendLaterOpen, setSendLaterOpen] = useState(false);
  const [scheduledDialogOpen, setScheduledDialogOpen] = useState(false);
  // Set from "Send later": the next send schedules the message for this
  // time instead of posting it
  const [scheduledAt, setScheduledAt] = useState<Date | null>(null);
  const { scheduled, refresh: refreshScheduled } = useScheduledMessages(
    channelId,
    enabled,
    threadRootId,
  );

  // A send time belongs to this conversation's composer
  useEffect(() => setScheduledAt(null), [channelId, threadRootId]);

  // While a send time is set, the phone send button reads "Schedule"
  useEffect(() => {
    const sendButton = formRef.current?.querySelector<HTMLButtonElement>(
      "[data-trix-send-button]",
    );
    if (sendButton) setSendButtonScheduled(sendButton, !!scheduledAt);
  }, [formRef, scheduledAt]);

  // With a send time set, the composer's content is scheduled instead of
  // sent, and the composer clears as for a send
  const scheduleForm = (at: Date) =>
    submitForm({
      onSubmit: async (content) => {
        await scheduledMessagesService.create(channelId, content, at, {
          threadRootId,
          alsoInChannel: alsoInChannel?.(),
        });
        return { success: true };
      },
      onSuccess: () => {
        clearDraft();
        setScheduledAt(null);
        onScheduled?.();
        toast.success(`Scheduled for ${formatReminderTime(at)}`, {
          duration: SCHEDULED_TOAST_MS,
          closeButton: true,
        });
        refreshScheduled();
      },
    });

  // On a phone, a long press on the send button opens "Send later". The
  // button is added to the editor toolbar after mount, so listen on the form.
  useEffect(() => {
    const form = formRef.current;
    if (!form || !enabled) return;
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
  }, [formRef, enabled]);

  return {
    scheduled,
    refreshScheduled,
    scheduledAt,
    setScheduledAt,
    scheduleForm,
    sendLaterOpen,
    setSendLaterOpen,
    scheduledDialogOpen,
    setScheduledDialogOpen,
  };
}
