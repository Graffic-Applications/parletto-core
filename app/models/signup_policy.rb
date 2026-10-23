# Who may create an account or an organization on this instance.
#
# PARLETTO_SIGNUP=open (the default) lets anyone sign up and create
# organizations. PARLETTO_SIGNUP=invite_only closes the instance:
# - the first account can still sign up, so a fresh install can be set up;
# - after that, sign-up needs a pending, unexpired invitation token for the
#   same email address;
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

  # The invitation that lets this email sign up, or nil.
  def self.invitation_for(token, email)
    return if token.blank? || email.blank?

    invitation = OrganizationInvitation.active.find_by(token: token.to_s)
    invitation if invitation&.email.to_s.strip.casecmp?(email.to_s.strip)
  end

  def self.can_create_organization?(user)
    return true unless invite_only?

    user.organization_memberships.exists?(role: "owner") || user.id == User.minimum(:id)
  end
end
