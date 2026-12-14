import api from "../api";

export interface InvitationInfo {
  success: true;
  valid: true;
  already_member: boolean;
  logged_in?: boolean;
  // Signed in: whether this account's email is the invited one
  email_matches?: boolean;
  invited_email?: string;
  current_email?: string;
  // Signed out: whether the invited email has an account to log in to
  has_account?: boolean;
  organization: { id: number; name: string };
  signup_url?: string;
  redirect_url?: string;
}

// The invitation email's page, /invitations/:token
export const invitationsService = {
  show: (token: string) =>
    api.get<InvitationInfo>(`/invitations/${encodeURIComponent(token)}`),

  accept: (token: string) =>
    api.post<{ success: true; redirect_url: string; message: string }>(
      `/invitations/${encodeURIComponent(token)}`
    ),
};
