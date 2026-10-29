# Who may create an account or an organization on this instance.
#
# PARLETTO_SIGNUP=open (the default) lets anyone sign up and create
# organizations. PARLETTO_SIGNUP=invite_only closes the instance:
# - the first account can still sign up, so a fresh install can be set up;
# - after that, sign-up needs a pending, unexpired invitation token for the
#   same email address, or a usable shareable invite link (any email);
# - only users who own an organization, or the first account, can create one.
module SignupPolicy
  INVITATION_REQUIRED_MESSAGE = "Sign-up on this server is by invitation only. " \
    "Ask an organization owner to invite your email address, then use the link in the invitation.".freeze
  ORGANIZATION_CREATION_CLOSED_MESSAGE = "Only organization owners can create organizations on this server.".freeze

  def self.mode
    Rails.configuration.x.signup
  end

  def self.invite_only?
    mode == "invite_only"
  end

  # The first account never needs an invitation.
  def self.invitation_required?
    invite_only? && User.exists?
  end

  # The pending, unexpired invitation a token is for, whatever email signs up, or nil.
  def self.active_invitation(token)
    return if token.blank?

    OrganizationInvitation.active.find_by(token: token.to_s)
  end

  # The invitation that lets this email sign up, or nil.
  def self.invitation_for(token, email)
    return if email.blank?

    invitation = active_invitation(token)
    invitation if invitation&.email.to_s.strip.casecmp?(email.to_s.strip)
  end

  # The usable shareable invite link a join token is for, or nil (PCORE-231).
  # Any email can sign up with it: it counts as an invitation.
  def self.join_link(token)
    OrganizationJoinLink.find_usable(token)
  end

  # Shown when a valid invitation link is used with another email address.
  def self.invitation_email_mismatch_message(invitation)
    "This invitation is for #{invitation.email} and only works with that address. " \
      "Sign up with it to join #{invitation.organization.name}."
  end

  def self.can_create_organization?(user)
    return true unless invite_only?

    user.organization_memberships.exists?(role: "owner") || user.id == User.minimum(:id)
  end
end
