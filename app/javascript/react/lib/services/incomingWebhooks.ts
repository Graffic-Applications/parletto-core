import api from "../api";
import { IncomingWebhook } from "../../types";

// Incoming webhooks of the current organization (PCORE-229), for owners
export const incomingWebhooksService = {
  list: () =>
    api.get<{ success: true; incoming_webhooks: IncomingWebhook[] }>(
      "/api/v1/incoming_webhooks"
    ),

  create: (data: { name: string; channel_id: number }) =>
    api.post<{ success: true; incoming_webhook: IncomingWebhook }>(
      "/api/v1/incoming_webhooks",
      { incoming_webhook: data }
    ),

  destroy: (id: number) =>
    api.delete<{ success: true }>(`/api/v1/incoming_webhooks/${id}`),
};
