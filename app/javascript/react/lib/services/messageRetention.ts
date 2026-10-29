import api from "../api";

// How long the current organization keeps messages (PCORE-249), owners only.
// days is null when messages are kept forever, the default.
export interface MessageRetention {
  success: true;
  days: number | null;
  options: number[];
}

export const messageRetentionService = {
  show: () => api.get<MessageRetention>("/api/v1/message_retention"),

  update: (days: number | null) =>
    api.patch<MessageRetention>("/api/v1/message_retention", { days }),
};
