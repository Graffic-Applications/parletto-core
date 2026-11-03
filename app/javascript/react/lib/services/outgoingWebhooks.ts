import api from "../api";
import { OutgoingWebhook } from "../../types";

// Outgoing webhooks of the current organization (PCORE-272), for owners
export const outgoingWebhooksService = {
  list: () =>
    api.get<{ success: true; outgoing_webhooks: OutgoingWebhook[] }>(
      "/api/v1/outgoing_webhooks"
    ),

  create: (data: {
    name: string;
    url: string;
    channel_ids: number[];
    trigger_words: string[];
  }) =>
    api.post<{ success: true; outgoing_webhook: OutgoingWebhook }>(
      "/api/v1/outgoing_webhooks",
      { outgoing_webhook: data }
    ),

  enable: (id: number) =>
    api.post<{ success: true; outgoing_webhook: OutgoingWebhook }>(
      `/api/v1/outgoing_webhooks/${id}/enable`
    ),

  destroy: (id: number) =>
    api.delete<{ success: true }>(`/api/v1/outgoing_webhooks/${id}`),
};
