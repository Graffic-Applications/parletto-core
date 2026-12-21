require "net/smtp"

# Emails organization invitations when mail is configured. Without SMTP, or
# when the SMTP server refuses the message, the invitation is still saved, and
# invitees join by signing up (or logging in) with the invited address, so the
# owner is told to share the sign-up link.
module InvitationDelivery
  extend ActiveSupport::Concern

  # Failures talking to the SMTP server. Anything else is a bug and still raises.
  DELIVERY_ERRORS = [
    Net::SMTPError, Timeout::Error, SocketError, SystemCallError, IOError, OpenSSL::SSL::SSLError
  ].freeze

  private

  # A host's MembershipPolicy (a seat cap) refuses before the invitation is
  # sent or resent, so the owner hears of it, not the invitee
  # (MembershipPolicy::Denied, see ErrorHandler). The invitee's account, when
  # they have one, else nil.
  def check_membership_policy_for_invitation!(organization, email)
    MembershipPolicy.check_add_member!(organization, User.find_by(email: email.to_s.strip.downcase.presence))
  end

  # Audit log entry for a new invitation, with the role and, for a guest, the
  # channels they will join
  def record_invitation_event(invitation)
    AuditEvent.record!(organization: invitation.organization, actor: invitation.invited_by, action: "member_invited",
      metadata: invitation_audit_metadata(invitation))
  end

  # A pending invitation withdrawn by +actor+, with the same
  # metadata as its member_invited row. No target: the invitation is destroyed.
  # Destroys it and records the event together; false when it could not be destroyed.
  # The invitee's open tabs drop it from their notification inbox.
  def rescind_invitation_with_event(invitation, actor:)
    metadata = invitation_audit_metadata(invitation)
    invitees = invitation.user_notifications.includes(:user).map(&:user)
    rescinded = OrganizationInvitation.transaction do
      raise ActiveRecord::Rollback unless invitation.destroy

      AuditEvent.record!(organization: invitation.organization, actor: actor, action: "member_invitation_rescinded", metadata: metadata)
      true
    end || false
    invitees.each { |user| UserNotification.broadcast_changed(user) } if rescinded
    rescinded
  end

  def invitation_audit_metadata(invitation)
    metadata = { email: invitation.email, role: invitation.role }
    metadata[:channels] = invitation.guest_channels.order(:name).map { |c| { name: c.name, private: c.private_channel? } } if invitation.guest?
    metadata
  end

  # A new or resent invitation: in the invitee's notification inbox, with a
  # push, when they already have an account (UserNotification), and by
  # email when mail is configured. Returns whether the email went out.
  def deliver_invitation(invitation)
    UserNotification.notify_invitation(invitation)
    deliver_invitation_email(invitation)
  end

  # Returns true when the email was handed to the mailer, and records it on
  # the invitation. A failed resend keeps an earlier email on record.
  def deliver_invitation_email(invitation)
    emailed = attempt_invitation_email(invitation)
    invitation.update_column(:emailed, true) if emailed
    invitation.update_column(:emailed, false) if !emailed && !invitation.emailed
    emailed
  end

  def attempt_invitation_email(invitation)
    return false unless ApplicationMailer.configured?

    OrganizationInvitationMailer.invitation_email(invitation).deliver_now
    true
  rescue *DELIVERY_ERRORS => e
    Rails.logger.error("Invitation email for invitation #{invitation.id} could not be sent: #{e.class}")
    Rails.error.report(e, handled: true, context: { invitation_id: invitation.id })
    @invitation_delivery_failed = true
    false
  end

  def invitation_not_emailed_message(invitation)
    reason = @invitation_delivery_failed ? "The invitation email could not be sent." : "#{ApplicationMailer::NOT_CONFIGURED_MESSAGE} No invitation email was sent."
    "#{reason} Ask #{invitation.email} to open #{invitation_url(invitation.token)} and log in or sign up with that email address to join."
  end
end
