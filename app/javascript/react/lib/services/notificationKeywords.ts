import api from '../api';

// Words that notify the current user like a mention (PCORE-253)
export interface NotificationKeyword {
  id: number;
  keyword: string;
}

export const NOTIFICATION_KEYWORDS_MAX = 20;
export const NOTIFICATION_KEYWORD_MAX_LENGTH = 40;

export const notificationKeywordsService = {
  list: () =>
    api.get<{ notification_keywords: NotificationKeyword[] }>(
      '/api/v1/notification_keywords'
    ),

  create: (keyword: string) =>
    api.post<{ notification_keyword: NotificationKeyword }>(
      '/api/v1/notification_keywords',
      { notification_keyword: { keyword } }
    ),

  destroy: (id: number) =>
    api.delete<{ success: true }>(`/api/v1/notification_keywords/${id}`),
};
