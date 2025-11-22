import api from "../api";

export interface Organization {
  id: number;
  name: string;
  description?: string;
  icon_url?: string;
  member_count?: number;
  user_role?: "owner" | "member";
  created_at: string;
  updated_at: string;
}

export interface OrganizationMembership {
  id: number;
  organization_id: number;
  user_id: number;
  role: "owner" | "member";
  created_at: string;
}

export interface OrganizationMember {
  id: number;
  name: string;
  email: string;
  photo_url?: string;
  role: "owner" | "member";
  joined_at: string;
}

export interface OrganizationInvitation {
  id: number;
  email: string;
  invited_by_name: string;
  created_at: string;
  expires_at: string;
}

export const organizationsService = {
  list: () =>
    api.get<{ organizations: Organization[] }>("/api/v1/organizations"),

  show: (id: number) =>
    api.get<{ organization: Organization }>(`/api/v1/organizations/${id}`),

  create: (data: { name: string }) =>
    api.post<{ success: true; organization: Organization }>(
      "/api/v1/organizations",
      {
        organization: data,
      }
    ),

  switch: (id: number) =>
    api.patch<{ success: true; organization: Organization }>(
      `/api/v1/organizations/${id}/switch`
    ),

  uploadIcon: (id: number, file: File) => {
    const formData = new FormData();
    formData.append("icon", file);
    return api.post<{ success: true; icon_url: string }>(
      `/api/v1/organizations/${id}/icon`,
      formData
    );
  },

  getMembers: (id: number) =>
    api.get<{
      members: OrganizationMember[];
      pending_invitations: OrganizationInvitation[];
      expired_invitations: OrganizationInvitation[];
    }>(`/api/v1/organizations/${id}/members`),

  inviteMember: (id: number, email: string) => {
    const formData = new FormData();
    formData.append("organization_invitation[email]", email);
    return api.post<{
      success: true;
      message: string;
      invitation: OrganizationInvitation;
    }>(`/api/v1/organizations/${id}/invite_member`, formData);
  },

  rescindInvitation: (id: number, invitationId: number) =>
    api.delete<{
      success: true;
      message: string;
    }>(`/api/v1/organizations/${id}/invitations/${invitationId}`),

  resendInvitation: (id: number, invitationId: number) =>
    api.post<{
      success: true;
      message: string;
    }>(`/api/v1/organizations/${id}/invitations/${invitationId}/resend`),

  removeMember: (id: number, userId: number) =>
    api.delete<{
      success: true;
      message: string;
    }>(`/api/v1/organizations/${id}/members/${userId}`),

  updateMemberRole: (id: number, userId: number, role: "owner" | "member") => {
    const formData = new FormData();
    formData.append("role", role);
    return api.patch<{
      success: true;
      message: string;
    }>(`/api/v1/organizations/${id}/members/${userId}`, formData);
  },

  delete: (id: number) =>
    api.delete<{
      success: true;
      message: string;
    }>(`/organizations/${id}/settings/details`),
};
