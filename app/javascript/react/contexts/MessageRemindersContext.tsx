import React, { createContext, useCallback, useContext, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Message, MessageReminder } from "../types";
import { messageRemindersService } from "../lib/services/messageReminders";
import { extractErrorMessage } from "../lib/utils/errorHandling";
import { messagePath } from "../lib/utils/messageLinks";
import {
  ReminderPreset,
  formatReminderTime,
} from "../lib/utils/reminderPresets";
import { BrowserNotifications } from "../lib/utils/browserNotifications";
import {
  NotificationData,
  useNotificationSubscription,
} from "./NotificationsContext";

/**
 * "Remind me about this" on a message, private to the user. Holds
 * the pending reminders in the organization for the Reminders list on the
 * Saved page, sets one from a message's menu or a Saved row, changes one
 * (a new reminder, then the old one cancelled) and cancels one. When a
 * reminder comes due the server sends "message_reminder": this shows it as a
 * toast linking to the message and, if the page is in the background and
 * browser notifications are allowed, as a browser notification too.
 */
interface MessageRemindersContextType {
  reminders: MessageReminder[];
  isLoading: boolean;
  // A preset, or a custom time. With replacing, the reminder with that id
  // is cancelled once the new one is set, so a failure keeps the old one.
  remind: (
    message: Pick<Message, "id">,
    when: ReminderPreset | Date,
    options?: { replacing?: number }
  ) => Promise<void>;
  cancel: (reminderId: number) => Promise<void>;
  refresh: () => Promise<void>;
}

const MessageRemindersContext = createContext<
  MessageRemindersContextType | undefined
>(undefined);

export const messageRemindersQueryKey = (organizationId: number | string) => [
  "messageReminders",
  String(organizationId),
];

export const reminderText = (reminder: MessageReminder) =>
  `Reminder: ${reminder.message.user.name}: ${
    reminder.message.excerpt || "(attachment)"
  }`;

export const MessageRemindersProvider: React.FC<{
  organizationId: number | string;
  children: React.ReactNode;
}> = ({ organizationId, children }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: messageRemindersQueryKey(organizationId),
    queryFn: () => messageRemindersService.list(),
    enabled: !!organizationId,
  });

  const refresh = useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: messageRemindersQueryKey(organizationId),
      }),
    [queryClient, organizationId]
  );

  const remind = useCallback(
    async (
      message: Pick<Message, "id">,
      when: ReminderPreset | Date,
      { replacing }: { replacing?: number } = {}
    ) => {
      const at = when instanceof Date ? when : when.at(new Date());
      try {
        await messageRemindersService.create(message.id, at);
        if (replacing) {
          // Already delivered or cancelled elsewhere: nothing left to replace
          await messageRemindersService.cancel(replacing).catch(() => {});
        }
        toast.success(
          `Reminder ${replacing ? "changed to" : "set for"} ${formatReminderTime(at)}`
        );
      } catch (error) {
        toast.error(
          extractErrorMessage(
            error,
            replacing ? "Couldn't change the reminder" : "Couldn't set the reminder"
          )
        );
      }
      await refresh();
    },
    [refresh]
  );

  const cancel = useCallback(
    async (reminderId: number) => {
      try {
        await messageRemindersService.cancel(reminderId);
        toast.success("Reminder cancelled");
      } catch (error) {
        toast.error(
          extractErrorMessage(error, "Couldn't cancel the reminder")
        );
      }
      await refresh();
    },
    [refresh]
  );

  useNotificationSubscription((data: NotificationData) => {
    if (data.type !== "message_reminder") return;
    const reminder = data.reminder as MessageReminder | undefined;
    if (!reminder) return;

    const path = messagePath(
      reminder.organization_id,
      reminder.channel_id,
      reminder.message_id,
      reminder.thread_root_id
    );
    const text = reminderText(reminder);

    // Stays until dismissed, so a reminder isn't missed
    toast(text, {
      id: `message-reminder-${reminder.id}`,
      duration: Infinity,
      closeButton: true,
      action: { label: "View message", onClick: () => navigate(path) },
    });

    if (document.visibilityState !== "visible") {
      BrowserNotifications.showNotification("Reminder", {
        body: text.replace(/^Reminder: /, ""),
        tag: `message-reminder-${reminder.id}`,
        data: { url: path },
      });
    }

    void refresh();
  });

  const value = useMemo(
    () => ({
      reminders: data?.reminders ?? [],
      isLoading,
      remind,
      cancel,
      refresh,
    }),
    [data, isLoading, remind, cancel, refresh]
  );

  return (
    <MessageRemindersContext.Provider value={value}>
      {children}
    </MessageRemindersContext.Provider>
  );
};

// Undefined outside the organization layout, where there is nothing to remind
export const useMessageReminders = () => useContext(MessageRemindersContext);
