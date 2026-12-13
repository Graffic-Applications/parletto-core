import api from "../api";
import { BlockedUser } from "../../types";

export interface BlocksResponse {
  success: true;
  // Newest block first
  blocks: BlockedUser[];
  user_ids: number[];
}

// "Block user", private to the current user, in every organization
export const blocksService = {
  list: () => api.get<BlocksResponse>("/api/v1/blocks"),

  block: (userId: number) =>
    api.post<{ success: true; block: BlockedUser }>("/api/v1/blocks", {
      user_id: userId,
    }),

  unblock: (userId: number) =>
    api.delete<{ success: true }>(`/api/v1/blocks/${userId}`),
};
