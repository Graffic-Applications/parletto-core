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

  # Audit log entry for a new invitation, with the role and, for a guest, the
  # channels they will join (PCORE-264)
  def record_invitation_event(invitation)
    metadata = { email: invitation.email, role: invitation.role }
    metadata[:channels] = invitation.guest_channels.order(:name).map { |c| { name: c.name, private: c.private_channel? } } if invitation.guest?
    AuditEvent.record!(organization: invitation.organization, actor: invitation.invited_by, action: "member_invited", metadata: metadata)
  end

  # Returns true when the email was handed to the mailer.
  def deliver_invitation_email(invitation)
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
    "#{reason} Ask #{invitation.email} to sign up at #{signup_url(invitation_token: invitation.token)} (or log in) with that email address to join."
  end
end
