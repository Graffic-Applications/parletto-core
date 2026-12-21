# Who may join an organization, and who may create one: an extension point
# for hosts that cap seats or organizations (PCORE-702). Core always allows
# and does nothing on a change; a host plugs in its own rules from an
# initializer, without editing core files:
#
#   Rails.configuration.x.membership_policy = MyMembershipPolicy
#
# The policy is a class or an instance that responds to:
#   can_add_member?(organization, user = nil)  # user is nil at invite-send time
#   can_create_organization?(user)
#   on_membership_change(organization)         # optional
# The two checks answer a PolicyDecision, or true/false. A denial's reason
# is shown to the person as it is. See docs/self-hosting.md.
#
# Every path that adds someone to an organization asks can_add_member?:
# accepting an invitation, joining with an invite link, Slack and Parletto
# imports. Sending or resending an invitation asks too, with no user, so an
# owner learns before the invitee does. Creating an organization asks
# can_create_organization? (after SignupPolicy); the owner membership it
# comes with isn't asked again. The first-run setup is always allowed.
# Bots are never members, so they're never asked about.
#
# on_membership_change runs after a membership is created, destroyed or
# changes role (core has no deactivated memberships; a role change is the
# nearest thing), after the commit. Rails.configuration.x.on_membership_change
# may name another callable or an ActiveJob class (perform_later) for it.
# Deleting a whole organization doesn't call it.
module MembershipPolicy
  SEAT_LIMIT_MESSAGE = "This organization can't add more people right now.".freeze
  ORGANIZATION_LIMIT_MESSAGE = "You can't create another organization right now.".freeze

  # A denied check on a path that adds a member: controllers show the reason
  # (ErrorHandler, a 403 in JSON with code "membership_policy").
  class Denied < StandardError
    CODE = "membership_policy".freeze

    def code
      CODE
    end
  end

  # Allows everything, does nothing on a change
  module Default
    def self.can_add_member?(_organization, _user = nil)
      PolicyDecision.allow
    end

    def self.can_create_organization?(_user)
      PolicyDecision.allow
    end

    def self.on_membership_change(_organization); end
  end

  # An unset config.x key is an empty OrderedOptions, so blank
  def self.implementation
    Rails.configuration.x.membership_policy.presence || Default
  end

  def self.can_add_member?(organization, user = nil)
    return PolicyDecision.allow if user&.bot?

    PolicyDecision.wrap(implementation.can_add_member?(organization, user), default_reason: SEAT_LIMIT_MESSAGE)
  end

  def self.can_create_organization?(user)
    PolicyDecision.wrap(implementation.can_create_organization?(user), default_reason: ORGANIZATION_LIMIT_MESSAGE)
  end

  # Raises Denied with the policy's reason
  def self.check_add_member!(organization, user = nil)
    decision = can_add_member?(organization, user)
    raise Denied, decision.reason if decision.denied?
  end

  # A failing hook is reported, never undoes or fails the change it was told about
  def self.on_membership_change(organization)
    implementation.on_membership_change(organization) if implementation.respond_to?(:on_membership_change)

    hook = Rails.configuration.x.on_membership_change.presence
    if hook.respond_to?(:perform_later)
      hook.perform_later(organization)
    elsif hook.respond_to?(:call)
      hook.call(organization)
    end
  rescue StandardError => e
    Rails.error.report(e, handled: true, context: { organization_id: organization&.id })
  end
end
