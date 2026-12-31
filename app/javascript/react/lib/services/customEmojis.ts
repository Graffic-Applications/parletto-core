import api from "../api";
import { CustomEmoji } from "../../types";

// Custom emoji of the current organization: members list them,
// owners add and delete them and their aliases
export const customEmojisService = {
  list: () =>
    api.get<{ success: true; custom_emojis: CustomEmoji[] }>(
      "/api/v1/custom_emojis"
    ),

  create: (name: string, image: File) => {
    const formData = new FormData();
    formData.append("name", name);
    formData.append("image", image);
    return api.post<{ success: true; custom_emoji: CustomEmoji }>(
      "/api/v1/custom_emojis",
      formData
    );
  },

  // Another name for "👍" or ":shipit:"
  createAlias: (name: string, aliasFor: string) =>
    api.post<{ success: true; custom_emoji: CustomEmoji }>(
      "/api/v1/custom_emojis",
      { name, alias_for: aliasFor }
    ),

  destroy: (id: number) =>
    api.delete<{ success: true }>(`/api/v1/custom_emojis/${id}`),
};
