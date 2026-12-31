import React, { useEffect, useState } from "react";
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { toast } from "sonner";
import {
  OrganizationMember,
  OrganizationInvitation,
  GuestChannelChoice,
  InvitationRole,
  OrganizationRole,
} from "../../types";
import { organizationsService } from "../../lib/services/organizations";
import { useAuth } from "../../contexts/AuthContext";
import { useOrganization } from "../../contexts/OrganizationContext";
import { useNotificationSubscription } from "../../contexts/NotificationsContext";
import { PageHeader } from "../layout/PageHeader";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { formatFullDate, formatLongDateTime } from "../../lib/utils/dateFormatting";
import { copyToClipboard } from "../../lib/utils/clipboard";
import { InviteLinksSection } from "../forms/InviteLinksSection";
import { GuestBadge } from "../ui/GuestBadge";
import { TwoFactorBadge, WITHOUT_TWO_FACTOR_FILTER } from "../ui/TwoFactorBadge";
import { PolicyNotice } from "../ui/PolicyNotice";
import { policyDenial } from "../../lib/utils/policyDenial";

// One string so it can be found in the built bundle
const WITHOUT_TWO_FACTOR_LABEL = "Without two-factor sign-in";

const ROLE_ORDER: OrganizationRole[] = ["owner", "member", "guest"];
const ROLE_LABELS: Record<OrganizationRole, string> = {
  owner: "Admin",
  member: "Member",
  guest: "Guest",
};
const ROLE_BADGE_CLASSES: Record<OrganizationRole, string> = {
  owner: "bg-purple-100 text-purple-800",
  member: "bg-blue-100 text-blue-800",
  guest: "bg-amber-100 text-amber-800",
};

// "Sent" only when the email is known to have gone out: without SMTP, or when
// delivery failed, the invitation was only created
const invitationDateLine = (invitation: OrganizationInvitation) => {
  const date = formatLongDateTime(invitation.created_at);
  if (invitation.emailed) return `Sent ${date}`;
  if (invitation.emailed === false) {
    return `Created ${date}, not emailed${invitation.signup_url ? ": copy the link" : ""}`;
  }
  return `Invited ${date}`;
};

export const OrganizationSettingsMembersPage: React.FC = () => {
  const { organizationId } = useParams<{ organizationId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  // Opened by the composer's /invite_people: straight to the email field
  const invitePeople =
    (useLocation().state as { invitePeople?: boolean } | null)
      ?.invitePeople === true;
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [pendingInvitations, setPendingInvitations] = useState<
    OrganizationInvitation[]
  >([]);
  const [expiredInvitations, setExpiredInvitations] = useState<
    OrganizationInvitation[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [inviteEmail, setInviteEmail] = useState("");
  // Inviting straight in as a guest to chosen channels
  const [inviteRole, setInviteRole] = useState<InvitationRole>("member");
  const [inviteChannelIds, setInviteChannelIds] = useState<number[]>([]);
  const [guestChannelChoices, setGuestChannelChoices] = useState<
    GuestChannelChoice[]
  >([]);
  const [inviting, setInviting] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  // How to share an invitation that was not emailed. Shown in the page, not
  // in a toast: a toast that stays open sits over the new row's Copy link
  // and Rescind buttons.
  const [invitationNotice, setInvitationNotice] = useState<string | null>(
    null
  );
  // A host membership policy's reason for refusing an invitation, next to
  // the invite form or the expired invitation's Resend button, until
  // dismissed
  const [policyNotice, setPolicyNotice] = useState<{
    reason: string;
    invitationId?: number;
  } | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState<number | null>(null);
  const [rescindDialogOpen, setRescindDialogOpen] = useState(false);
  const [invitationToRescind, setInvitationToRescind] = useState<{
    id: number;
    email: string;
  } | null>(null);
  const [removeMemberDialogOpen, setRemoveMemberDialogOpen] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<{
    id: number;
    name: string;
  } | null>(null);

  useEffect(() => {
    fetchMembers();
  }, [organizationId]);

  // Someone joined through an invitation or invite link: they move out of
  // Pending without a reload
  useNotificationSubscription((data) => {
    if (data.type !== "members_changed") return;
    const orgId = organizationId
      ? parseInt(organizationId)
      : currentOrganization?.id;
    if (data.organization_id === orgId) fetchMembers();
  });

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = () => {
      if (dropdownOpen !== null) {
        setDropdownOpen(null);
      }
    };
    document.addEventListener("click", handleClickOutside);
    return () => {
      document.removeEventListener("click", handleClickOutside);
    };
  }, [dropdownOpen]);

  const fetchMembers = async () => {
    try {
      const orgId = organizationId
        ? parseInt(organizationId)
        : currentOrganization?.id;
      if (!orgId) {
        navigate("/");
        return;
      }

      const response = await organizationsService.getMembers(orgId);
      setMembers(response.members);
      setPendingInvitations(response.pending_invitations);
      setExpiredInvitations(response.expired_invitations);
      setGuestChannelChoices(response.guest_channel_choices ?? []);
    } catch (error) {
      console.error("Failed to fetch members:", error);
      setErrors(["Failed to load members. Please try again."]);
    } finally {
      setLoading(false);
    }
  };

  // Without SMTP, or when the email could not be sent, the invitation is
  // saved but not emailed; the message says how to share it instead, so
  // keep it on screen until dismissed.
  const showInvitationResult = (response: {
    email_sent: boolean;
    message: string;
  }) => {
    if (response.email_sent) {
      setInvitationNotice(null);
      toast.success(response.message);
    } else {
      setInvitationNotice(response.message);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);
    setInvitationNotice(null);
    setPolicyNotice(null);
    if (inviteRole === "guest" && inviteChannelIds.length === 0) {
      setErrors(["Choose at least one channel for a guest"]);
      return;
    }
    setInviting(true);

    try {
      const orgId = organizationId
        ? parseInt(organizationId)
        : currentOrganization?.id;
      if (!orgId) return;

      const response = await organizationsService.inviteMember(
        orgId,
        inviteEmail.trim(),
        inviteRole,
        inviteRole === "guest" ? inviteChannelIds : []
      );
      showInvitationResult(response);
      setInviteEmail("");
      setInviteRole("member");
      setInviteChannelIds([]);
      await fetchMembers();
    } catch (err: unknown) {
      const reason = policyDenial(err);
      if (reason) {
        setPolicyNotice({ reason });
        return;
      }
      const maybeErr = err as { errors?: unknown; message?: string };
      const errorMessage = maybeErr.errors
        ? Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[]).join(", ")
          : String(maybeErr.errors)
        : maybeErr.message || "Failed to send invitation. Please try again.";
      setErrors(
        Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[])
          : [errorMessage]
      );
      toast.error(errorMessage);
    } finally {
      setInviting(false);
    }
  };

  const openRemoveMemberDialog = (userId: number, userName: string) => {
    setMemberToRemove({ id: userId, name: userName });
    setRemoveMemberDialogOpen(true);
  };

  const closeRemoveMemberDialog = () => {
    setRemoveMemberDialogOpen(false);
    setMemberToRemove(null);
  };

  const handleRemoveMember = async () => {
    if (!memberToRemove) return;

    try {
      const orgId = organizationId
        ? parseInt(organizationId)
        : currentOrganization?.id;
      if (!orgId) return;

      const response = await organizationsService.removeMember(
        orgId,
        memberToRemove.id
      );
      toast.success(response.message);
      await fetchMembers();
      closeRemoveMemberDialog();
    } catch (err: unknown) {
      const maybeErr = err as { errors?: unknown; message?: string };
      const errorMessage = maybeErr.errors
        ? Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[]).join(", ")
          : String(maybeErr.errors)
        : maybeErr.message || "Failed to remove member. Please try again.";
      setErrors(
        Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[])
          : [errorMessage]
      );
      toast.error(errorMessage);
    }
  };

  const handleUpdateRole = async (
    userId: number,
    newRole: OrganizationRole
  ) => {
    try {
      const orgId = organizationId
        ? parseInt(organizationId)
        : currentOrganization?.id;
      if (!orgId) return;

      const response = await organizationsService.updateMemberRole(
        orgId,
        userId,
        newRole
      );
      toast.success(response.message);
      await fetchMembers();
    } catch (err: unknown) {
      const maybeErr = err as { errors?: unknown; message?: string };
      const errorMessage = maybeErr.errors
        ? Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[]).join(", ")
          : String(maybeErr.errors)
        : maybeErr.message || "Failed to update member role. Please try again.";
      setErrors(
        Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[])
          : [errorMessage]
      );
      toast.error(errorMessage);
    }
  };

  const handleResendInvitation = async (invitationId: number) => {
    setPolicyNotice(null);
    try {
      const orgId = organizationId
        ? parseInt(organizationId)
        : currentOrganization?.id;
      if (!orgId) return;

      const response = await organizationsService.resendInvitation(
        orgId,
        invitationId
      );
      showInvitationResult(response);
      await fetchMembers();
    } catch (err: unknown) {
      const reason = policyDenial(err);
      if (reason) {
        setPolicyNotice({ reason, invitationId });
        return;
      }
      const maybeErr = err as { errors?: unknown; message?: string };
      const errorMessage = maybeErr.errors
        ? Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[]).join(", ")
          : String(maybeErr.errors)
        : maybeErr.message || "Failed to resend invitation. Please try again.";
      setErrors(
        Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[])
          : [errorMessage]
      );
      toast.error(errorMessage);
    }
  };

  // Without SMTP the owner shares each invitation's sign-up link by hand.
  // Where the browser won't copy at all, the link is shown in the page to
  // copy from instead.
  const handleCopyInvitationLink = async (signupUrl: string) => {
    try {
      await copyToClipboard(signupUrl);
      toast.success("Invitation link copied");
    } catch {
      setInvitationNotice(`Copy this invitation link: ${signupUrl}`);
    }
  };

  const openRescindDialog = (invitationId: number, email: string) => {
    setInvitationToRescind({ id: invitationId, email });
    setRescindDialogOpen(true);
  };

  const closeRescindDialog = () => {
    setRescindDialogOpen(false);
    setInvitationToRescind(null);
  };

  const handleRescindInvitation = async () => {
    if (!invitationToRescind) return;

    try {
      const orgId = organizationId
        ? parseInt(organizationId)
        : currentOrganization?.id;
      if (!orgId) return;

      const response = await organizationsService.rescindInvitation(
        orgId,
        invitationToRescind.id
      );
      toast.info(response.message);
      await fetchMembers();
      closeRescindDialog();
    } catch (err: unknown) {
      const maybeErr = err as { errors?: unknown; message?: string };
      const errorMessage = maybeErr.errors
        ? Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[]).join(", ")
          : String(maybeErr.errors)
        : maybeErr.message || "Failed to rescind invitation. Please try again.";
      setErrors(
        Array.isArray(maybeErr.errors)
          ? (maybeErr.errors as string[])
          : [errorMessage]
      );
      toast.error(errorMessage);
    }
  };


  // Only owners get each member's two-factor status; the filter
  // lives in the URL so Settings → Details can link straight to it
  const showTwoFactor = members.some(
    (member) => member.two_factor_enabled !== undefined
  );
  const withoutTwoFactorOnly =
    showTwoFactor && searchParams.get("filter") === WITHOUT_TWO_FACTOR_FILTER;
  const visibleMembers = withoutTwoFactorOnly
    ? members.filter((member) => !member.two_factor_enabled)
    : members;

  const setWithoutTwoFactorOnly = (on: boolean) => {
    const next = new URLSearchParams(searchParams);
    if (on) {
      next.set("filter", WITHOUT_TWO_FACTOR_FILTER);
    } else {
      next.delete("filter");
    }
    setSearchParams(next, { replace: true });
  };

  if (loading) {
    return (
      <div className="p-6">
        <div className="text-gray-600">Loading...</div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="max-w-6xl">
        <PageHeader
          title="Members"
          description="Manage your organization's members and invitations."
          onBack={() => {
            navigate(
              organizationId ? `/organizations/${organizationId}/settings` : "/"
            );
          }}
          backAriaLabel="Back to organization"
        />

        {errors.length > 0 && (
          <div className="mb-4 bg-error/10 border border-error/40 text-error px-4 py-3 rounded">
            <ul className="list-disc list-inside">
              {errors.map((error, index) => (
                <li key={index}>{error}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Invite New Member Section */}
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
          <div className="px-6 py-4 border-b border-gray-200">
            <h3 className="text-lg font-semibold text-gray-900">
              Invite New Member
            </h3>
            <p className="text-sm text-gray-500 mt-1">
              Send an invitation to join your organization, as a member or
              as a guest who sees only the channels you choose.
            </p>
          </div>

          <div className="p-6">
            <form onSubmit={handleInvite} className="space-y-4">
              <div className="flex flex-col gap-4 sm:flex-row">
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor="email"
                    className="block text-sm font-medium text-gray-700 mb-2"
                  >
                    Email Address
                  </label>
                  <input
                    type="email"
                    id="email"
                    name="organization_invitation[email]"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-parletto-plum focus:border-transparent"
                    placeholder="Enter email address"
                    autoFocus={invitePeople}
                    required
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={inviting}
                    className="w-full sm:w-auto bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-6 min-h-11 md:min-h-0 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {inviting ? "Sending..." : "Send Invitation"}
                  </button>
                </div>
              </div>

              <fieldset>
                <legend className="block text-sm font-medium text-gray-700 mb-2">
                  Invite as
                </legend>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  <label className="flex items-center gap-2 text-sm text-gray-700 min-h-11 md:min-h-0">
                    <input
                      type="radio"
                      name="organization_invitation[role]"
                      value="member"
                      checked={inviteRole === "member"}
                      onChange={() => setInviteRole("member")}
                    />
                    Member
                  </label>
                  <label className="flex items-center gap-2 text-sm text-gray-700 min-h-11 md:min-h-0">
                    <input
                      type="radio"
                      name="organization_invitation[role]"
                      value="guest"
                      checked={inviteRole === "guest"}
                      onChange={() => setInviteRole("guest")}
                    />
                    Guest
                  </label>
                </div>
              </fieldset>

              {inviteRole === "guest" && (
                <fieldset>
                  <legend className="block text-sm font-medium text-gray-700">
                    Channels
                  </legend>
                  <p className="text-sm text-gray-500 mb-2">
                    A guest joins only the channels you choose and can&apos;t
                    see the rest of the organization.
                  </p>
                  {guestChannelChoices.length === 0 ? (
                    <p className="text-sm text-gray-500">
                      There are no channels to invite a guest to.
                    </p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto border border-gray-200 rounded-md divide-y divide-gray-100">
                      {guestChannelChoices.map((channel) => (
                        <label
                          key={channel.id}
                          className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 min-h-11 md:min-h-0"
                        >
                          <input
                            type="checkbox"
                            name="organization_invitation[channel_ids][]"
                            value={channel.id}
                            checked={inviteChannelIds.includes(channel.id)}
                            onChange={(e) =>
                              setInviteChannelIds((ids) =>
                                e.target.checked
                                  ? [...ids, channel.id]
                                  : ids.filter((id) => id !== channel.id)
                              )
                            }
                          />
                          <span className="truncate">
                            {channel.private ? "🔒" : "#"}
                            {channel.name}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </fieldset>
              )}
            </form>

            {policyNotice && policyNotice.invitationId === undefined && (
              <PolicyNotice
                reason={policyNotice.reason}
                onDismiss={() => setPolicyNotice(null)}
                className="mt-4"
              />
            )}

            {invitationNotice && (
              <div
                role="status"
                className="mt-4 flex items-start gap-3 bg-yellow-50 border border-yellow-200 text-yellow-900 px-4 py-3 rounded text-sm"
              >
                <p className="flex-1 min-w-0 break-words">{invitationNotice}</p>
                <button
                  type="button"
                  onClick={() => setInvitationNotice(null)}
                  aria-label="Dismiss"
                  className="shrink-0 p-1 -m-1 text-yellow-700 hover:text-yellow-900 transition-colors"
                >
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M6 18L18 6M6 6l12 12"
                    ></path>
                  </svg>
                </button>
              </div>
            )}
          </div>
        </div>

        <InviteLinksSection />

        {/* Current Members */}
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
          <div className="px-6 py-4 border-b border-gray-200">
            <h3 className="text-lg font-semibold text-gray-900">
              Current Members
            </h3>
            <p className="text-sm text-gray-500 mt-1">
              {members.length} {members.length === 1 ? "member" : "members"} in
              your organization. Guests see only the channels they're added to
              and the people in them.
            </p>
            {showTwoFactor && (
              <label className="mt-3 inline-flex items-center gap-2 text-sm text-gray-700 min-h-11 md:min-h-0">
                <input
                  type="checkbox"
                  checked={withoutTwoFactorOnly}
                  onChange={(e) => setWithoutTwoFactorOnly(e.target.checked)}
                  className="h-4 w-4 accent-parletto-plum"
                />
                {WITHOUT_TWO_FACTOR_LABEL}
              </label>
            )}
            {withoutTwoFactorOnly && (
              <p className="text-sm text-gray-500 mt-1" role="status">
                {visibleMembers.length === 0
                  ? "Everyone has two-factor sign-in on."
                  : `${visibleMembers.length} of ${members.length} without two-factor sign-in.`}
              </p>
            )}
          </div>

          <div className="divide-y divide-gray-200">
            {visibleMembers.map((member) => {
              const isCurrentUser = user?.id === member.id;
              // Check if current user is an owner by finding their membership
              const currentUserMember = members.find((m) => m.id === user?.id);
              const canManageMembers = currentUserMember?.role === "owner";

              return (
                <div
                  key={member.id}
                  className="px-6 py-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center min-w-0">
                    <div className="shrink-0 w-10 h-10 rounded-full bg-parletto-plum flex items-center justify-center text-off-white font-medium text-sm">
                      {member.photo_url ? (
                        <img
                          src={member.photo_url}
                          alt={member.name}
                          className="w-full h-full rounded-full object-cover"
                        />
                      ) : (
                        <span>{member.name.charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="ml-4 min-w-0">
                      <div className="flex items-center min-w-0">
                        <h4 className="text-sm font-medium text-gray-900 truncate">
                          {member.name}
                        </h4>
                        {isCurrentUser && (
                          <span className="ml-2 shrink-0 px-2 py-1 text-xs font-medium bg-gray-100 text-gray-800 rounded-full">
                            You
                          </span>
                        )}
                        {member.two_factor_enabled && (
                          <span className="ml-2 shrink-0 inline-flex">
                            <TwoFactorBadge />
                          </span>
                        )}
                      </div>
                      {member.title && (
                        <p
                          className="text-sm text-gray-700 truncate"
                          data-testid="member-title"
                        >
                          {member.title}
                        </p>
                      )}
                      <p className="text-sm text-gray-500 truncate">
                        {member.email}
                      </p>
                      <p className="text-xs text-gray-400">
                        Joined {formatFullDate(member.joined_at)}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center space-x-3">
                    {/* Role Badge */}
                    <span
                      className={`px-3 py-1 text-xs font-medium rounded-full ${ROLE_BADGE_CLASSES[member.role]}`}
                      data-testid="member-role"
                    >
                      {ROLE_LABELS[member.role]}
                    </span>

                    {/* Actions Dropdown - Only show to owners (admins) */}
                    {!isCurrentUser && canManageMembers && (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDropdownOpen(
                              dropdownOpen === member.id ? null : member.id
                            );
                          }}
                          aria-label={`Actions for ${member.name}`}
                          className="p-2 -m-2 max-md:p-3 max-md:-m-3 text-gray-400 hover:text-gray-600 transition-colors"
                        >
                          <svg
                            className="w-5 h-5"
                            fill="currentColor"
                            viewBox="0 0 20 20"
                          >
                            <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z"></path>
                          </svg>
                        </button>

                        {dropdownOpen === member.id && (
                          <div
                            className="absolute right-0 mt-2 w-48 bg-white rounded-md shadow-lg py-1 z-50 border border-gray-200"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {/* Change Role: owner (shown as admin), member or guest */}
                            {ROLE_ORDER.filter((role) => role !== member.role).map(
                              (role) => (
                                <button
                                  key={role}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleUpdateRole(member.id, role);
                                    setDropdownOpen(null);
                                  }}
                                  className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 transition-colors"
                                >
                                  Make {ROLE_LABELS[role]}
                                </button>
                              )
                            )}

                            {/* Remove Member */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openRemoveMemberDialog(member.id, member.name);
                                setDropdownOpen(null);
                              }}
                              className="block w-full text-left px-4 py-2 text-sm text-error hover:bg-error/10 transition-colors"
                            >
                              Remove Member
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Pending Invitations */}
        {pendingInvitations.length > 0 && (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200 mb-8">
            <div className="px-6 py-4 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-900">
                Pending Invitations
              </h3>
              <p className="text-sm text-gray-500 mt-1">
                {pendingInvitations.length}{" "}
                {pendingInvitations.length === 1 ? "invitation" : "invitations"}{" "}
                waiting for response.
              </p>
            </div>

            <div className="divide-y divide-gray-200">
              {pendingInvitations.map((invitation) => (
                <div
                  key={invitation.id}
                  className="px-6 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center min-w-0">
                    <div className="shrink-0 w-10 h-10 bg-yellow-100 rounded-full flex items-center justify-center">
                      <svg
                        className="w-5 h-5 text-yellow-600"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M16 12a4 4 0 10-8 0 4 4 0 008 0zm0 0v1.5a2.5 2.5 0 005 0V12a9 9 0 10-9 9m4.5-1.206a8.959 8.959 0 01-4.5 1.207"
                        ></path>
                      </svg>
                    </div>
                    <div className="ml-4 min-w-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <h4 className="text-sm font-medium text-gray-900 truncate">
                          {invitation.email}
                        </h4>
                        {invitation.role === "guest" && <GuestBadge />}
                      </div>
                      <p className="text-sm text-gray-500">
                        Invited by {invitation.invited_by_name}
                      </p>
                      {invitation.role === "guest" &&
                        invitation.channel_names.length > 0 && (
                          <p className="text-sm text-gray-500 break-words">
                            Joins{" "}
                            {invitation.channel_names
                              .map((name) => `#${name}`)
                              .join(", ")}
                          </p>
                        )}
                      <p className="text-xs text-gray-400">
                        {invitationDateLine(invitation)}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-3 pl-14 sm:pl-0">
                    <span className="px-3 py-1 text-xs font-medium bg-yellow-100 text-yellow-800 rounded-full">
                      Pending
                    </span>
                    <span className="text-xs text-gray-400">
                      Expires {formatFullDate(invitation.expires_at)}
                    </span>
                    {invitation.signup_url && (
                      <button
                        onClick={() =>
                          handleCopyInvitationLink(invitation.signup_url!)
                        }
                        aria-label={`Copy invitation link for ${invitation.email}`}
                        className="bg-parletto-plum/10 hover:bg-parletto-plum/20 text-parletto-plum text-xs font-medium py-1.5 px-4 rounded-md transition-colors"
                      >
                        Copy link
                      </button>
                    )}
                    <button
                      onClick={() =>
                        openRescindDialog(invitation.id, invitation.email)
                      }
                      className="bg-gray-200 hover:bg-gray-300 text-gray-700 text-xs font-medium py-1.5 px-4 rounded-md transition-colors"
                    >
                      Rescind
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Expired Invitations */}
        {expiredInvitations.length > 0 && (
          <div className="bg-white rounded-lg shadow-sm border border-gray-200">
            <div className="px-6 py-4 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-900">
                Expired Invitations
              </h3>
              <p className="text-sm text-gray-500 mt-1">
                {expiredInvitations.length}{" "}
                {expiredInvitations.length === 1
                  ? "expired invitation"
                  : "expired invitations"}{" "}
                that can be resent.
              </p>
            </div>

            <div className="divide-y divide-gray-200">
              {expiredInvitations.map((invitation) => (
                <div key={invitation.id} className="px-6 py-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center min-w-0">
                      <div className="shrink-0 w-10 h-10 bg-error/10 rounded-full flex items-center justify-center">
                        <svg
                          className="w-5 h-5 text-error"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M16 12a4 4 0 10-8 0 4 4 0 008 0zm0 0v1.5a2.5 2.5 0 005 0V12a9 9 0 10-9 9m4.5-1.206a8.959 8.959 0 01-4.5 1.207"
                          ></path>
                        </svg>
                      </div>
                      <div className="ml-4 min-w-0">
                        <h4 className="text-sm font-medium text-gray-900 truncate">
                          {invitation.email}
                        </h4>
                        <p className="text-sm text-gray-500">
                          Invited by {invitation.invited_by_name}
                        </p>
                        <p className="text-xs text-gray-400">
                          {invitationDateLine(invitation)}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center space-x-3 pl-14 sm:pl-0">
                      <span className="px-3 py-1 text-xs font-medium bg-error/10 text-error rounded-full">
                        Expired
                      </span>
                      <span className="text-xs text-gray-400">
                        Expired {formatFullDate(invitation.expires_at)}
                      </span>
                      <button
                        onClick={() => handleResendInvitation(invitation.id)}
                        className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white text-xs font-medium py-1.5 px-4 rounded-md transition-colors"
                      >
                        Resend
                      </button>
                    </div>
                  </div>
                  {policyNotice?.invitationId === invitation.id && (
                    <PolicyNotice
                      reason={policyNotice.reason}
                      onDismiss={() => setPolicyNotice(null)}
                      className="mt-3"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <Dialog open={rescindDialogOpen} onOpenChange={closeRescindDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rescind Invitation</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-gray-700">
              Are you sure you want to rescind the invitation to{" "}
              <span className="font-semibold">
                {invitationToRescind?.email}
              </span>
              ?
            </p>
            <div className="flex justify-end gap-3 pt-4">
              <button
                onClick={closeRescindDialog}
                className="px-4 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-md transition-colors font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleRescindInvitation}
                className="px-4 py-2 text-off-white bg-parletto-plum hover:bg-parletto-plum/90 rounded-md transition-colors font-medium"
              >
                Rescind Invitation
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={removeMemberDialogOpen}
        onOpenChange={closeRemoveMemberDialog}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove Member</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-gray-700">
              Are you sure you want to remove{" "}
              <span className="font-semibold">{memberToRemove?.name}</span> from
              the organization?
            </p>
            <div className="flex justify-end gap-3 pt-4">
              <button
                onClick={closeRemoveMemberDialog}
                className="px-4 py-2 text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-md transition-colors font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleRemoveMember}
                className="px-4 py-2 text-off-white bg-error hover:bg-error/90 rounded-md transition-colors font-medium"
              >
                Remove Member
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
