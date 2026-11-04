import api from '../api';

// Web Push on this device (PCORE-285). The subscription is the browser's
// PushSubscription.toJSON(): { endpoint, keys: { p256dh, auth } }
export interface PushSubscriptionPayload {
  endpoint?: string;
  keys?: Record<string, string>;
}

export const pushSubscriptionsService = {
  vapidPublicKey: () =>
    api.get<{ vapid_public_key: string }>('/api/v1/push/vapid_public_key'),

  subscribe: (subscription: PushSubscriptionPayload) =>
    api.post<{ push_subscription: { id: number; endpoint: string } }>(
      '/api/v1/push_subscriptions',
      { push_subscription: { endpoint: subscription.endpoint, keys: subscription.keys } }
    ),

  unsubscribe: (endpoint: string) =>
    api.delete<{ success: true }>('/api/v1/push_subscriptions', {
      body: JSON.stringify({ push_subscription: { endpoint } }),
    }),

  // One test notification to this device (PCORE-301)
  sendTest: (endpoint: string) =>
    api.post<Record<string, never>>('/api/v1/push_subscriptions/test', {
      push_subscription: { endpoint },
    }),
};
