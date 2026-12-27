import api from "../api";
import { SavedMessage } from "../../types";

export interface SavedMessagesResponse {
  success: true;
  // Newest save first, up to 100
  saved_messages: SavedMessage[];
  // Every saved message the user can still read
  message_ids: number[];
  // The completed ones among them
  completed_message_ids: number[];
}

export type SavedMessageStatus = "in_progress" | "completed";

export const savedMessagesService = {
  // Every save, or only those in progress or completed
  list: (status?: SavedMessageStatus) =>
    api.get<SavedMessagesResponse>(
      status
        ? `/api/v1/saved_messages?status=${status}`
        : "/api/v1/saved_messages"
    ),

  save: (messageId: number) =>
    api.post<{ success: true; saved_message: SavedMessage }>(
      `/api/v1/messages/${messageId}/save`
    ),

  setCompleted: (messageId: number, completed: boolean) =>
    api.patch<{ success: true; saved_message: SavedMessage }>(
      `/api/v1/messages/${messageId}/save`,
      { completed }
    ),

  unsave: (messageId: number) =>
    api.delete<{ success: true }>(`/api/v1/messages/${messageId}/save`),
};
