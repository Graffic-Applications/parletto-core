import api from "../api";
import {
  Organization,
  OrganizationMember,
  OrganizationInvitation,
  GuestChannelChoice,
  InvitationRole,
  OrganizationRole,
} from "../../types";

let switchedOrganizationId: number | null = null;

/** The organization this page last switched the session to, if any */
export const lastSwitchedOrganizationId = () => switchedOrganizationId;

/**
 * The organization this page last put the session in: its own last switch,
 * else the one its load did (the React layout says). The session is shared
 * by every tab, so when it is elsewhere now another tab moved it later, and
 * that choice stands (PCORE-820).
 */
export const organizationThisPageChose = (): number | null => {
  if (switchedOrganizationId !== null) return switchedOrganizationId;
  const id = Number(document.body.dataset.sessionOrganizationId);
  return Number.isInteger(id) && id > 0 ? id : null;
};

export const organizationsService = {
  list: () =>
    api.get<{
      organizations: Organization[];
      current_organization_id: number | null;
    }>("/api/v1/organizations"),

  show: (id: number) =>
    api.get<{ organization: Organization }>(`/api/v1/organizations/${id}`),

  create: (data: { name: string }) =>
    api.post<{ success: true; organization: Organization }>(
      "/api/v1/organizations",
      {
        organization: data,
      }
    ),

  // Owners only; turning it on needs the owner's own two-factor sign-in
  updateRequireTwoFactor: (id: number, requireTwoFactor: boolean) =>
    api.patch<{ success: true; organization: Organization }>(
      `/organizations/${id}/settings/details`,
      { organization: { require_two_factor: requireTwoFactor } }
    ),

  // Owners only: whether joining a channel posts "Bo joined #General"
  updateJoinMessagesEnabled: (id: number, enabled: boolean) =>
    api.patch<{ success: true; organization: Organization }>(
      `/organizations/${id}/settings/details`,
      { organization: { join_messages_enabled: enabled } }
    ),

  // Owners only: link previews under the organization's messages
  updateLinkPreviewsEnabled: (id: number, enabled: boolean) =>
    api.patch<{ success: true; organization: Organization }>(
      `/organizations/${id}/settings/details`,
      { organization: { link_previews_enabled: enabled } }
    ),

  // 204 No Content
  markAllRead: (id: number) =>
    api.post<Response>(`/api/v1/organizations/${id}/mark_all_read`),

  // Pages of another organization wait for this (OrganizationRouteGuard).
  // last_channel_id is the channel or DM the user last opened there, which
  // the switcher opens (PCORE-619); null when there is none any more.
  switch: async (id: number) => {
    const response = await api.patch<{
      success: true;
      organization: Organization;
      last_channel_id: number | null;
    }>(`/api/v1/organizations/${id}/switch`);
    switchedOrganizationId = id;
    return response;
  },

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
      guest_channel_choices: GuestChannelChoice[];
    }>(`/api/v1/organizations/${id}/members`),

  // A guest invitation needs channelIds, the only channels they join
  inviteMember: (
    id: number,
    email: string,
    role: InvitationRole = "member",
    channelIds: number[] = []
  ) => {
    const formData = new FormData();
    formData.append("organization_invitation[email]", email);
    formData.append("organization_invitation[role]", role);
    channelIds.forEach((channelId) =>
      formData.append("organization_invitation[channel_ids][]", String(channelId))
    );
    return api.post<{
      success: true;
      email_sent: boolean;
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
      email_sent: boolean;
      message: string;
    }>(`/api/v1/organizations/${id}/invitations/${invitationId}/resend`),

  removeMember: (id: number, userId: number) =>
    api.delete<{
      success: true;
      message: string;
    }>(`/api/v1/organizations/${id}/members/${userId}`),

  leave: (id: number) =>
    api.delete<{
      success: true;
      message: string;
    }>(`/api/v1/organizations/${id}/leave`),

  updateMemberRole: (id: number, userId: number, role: OrganizationRole) => {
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
