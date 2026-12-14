import api from "../api";

// The notification inbox (the bell): the current user's own, in every
// organization. For now, invitations to join another organization.
export interface InboxNotification {
  id: number;
  kind: "organization_invitation";
  read: boolean;
  created_at: string;
  invitation: {
    id: number;
    role: "member" | "guest";
    expires_at: string;
    invited_by_name: string | null;
    organization: { id: number; name: string; member_count: number };
  };
}

export interface InboxResponse {
  notifications: InboxNotification[];
  unread_count: number;
}

export const inboxService = {
  list: () => api.get<InboxResponse>("/api/v1/notifications"),

  markRead: () =>
    api.post<{ unread_count: number }>("/api/v1/notifications/read"),

  accept: (id: number) =>
    api.post<{
      success: true;
      organization: { id: number; name: string };
      redirect_url: string;
      message: string;
    }>(`/api/v1/notifications/${id}/accept`),

  decline: (id: number) =>
    api.post<{ success: true }>(`/api/v1/notifications/${id}/decline`),
};
