import api from "../api";
import { JoinLink, JoinLinkExpiry } from "../../types";

export interface JoinLinkInfo {
  success: true;
  valid: true;
  already_member: boolean;
  logged_in?: boolean;
  organization: { id: number; name: string };
  signup_url?: string;
  redirect_url?: string;
}

// Shareable invite links of the current organization, owners only (PCORE-231)
export const joinLinksService = {
  list: () =>
    api.get<{ success: true; join_links: JoinLink[] }>("/api/v1/join_links"),

  create: (data: { expires_in: JoinLinkExpiry; max_uses?: number | null }) =>
    api.post<{ success: true; join_link: JoinLink }>("/api/v1/join_links", {
      join_link: data,
    }),

  revoke: (id: number) =>
    api.delete<{ success: true }>(`/api/v1/join_links/${id}`),

  // The public join page: who the link is for, then joining it
  show: (token: string) =>
    api.get<JoinLinkInfo>(`/join/${encodeURIComponent(token)}`),

  join: (token: string) =>
    api.post<{ success: true; joined: boolean; redirect_url: string; message: string }>(
      `/join/${encodeURIComponent(token)}`
    ),
};
