import api from "../api";
import { MessageReminder } from "../../types";

export interface MessageRemindersResponse {
  success: true;
  // Pending reminders, soonest first, up to 100
  reminders: MessageReminder[];
}

export const messageRemindersService = {
  list: () => api.get<MessageRemindersResponse>("/api/v1/message_reminders"),

  create: (messageId: number, remindAt: Date) =>
    api.post<{ success: true; reminder: MessageReminder }>(
      `/api/v1/messages/${messageId}/reminders`,
      { remind_at: remindAt.toISOString() }
    ),

  cancel: (reminderId: number) =>
    api.delete<{ success: true }>(`/api/v1/message_reminders/${reminderId}`),
};
