import api from "../api";
import { SavedMessage } from "../../types";

export interface SavedMessagesResponse {
  success: true;
  // Newest save first, up to 100
  saved_messages: SavedMessage[];
  // Every saved message the user can still read
  message_ids: number[];
}

export const savedMessagesService = {
  list: () => api.get<SavedMessagesResponse>("/api/v1/saved_messages"),

  save: (messageId: number) =>
    api.post<{ success: true; saved_message: SavedMessage }>(
      `/api/v1/messages/${messageId}/save`
    ),

  unsave: (messageId: number) =>
    api.delete<{ success: true }>(`/api/v1/messages/${messageId}/save`),
};
