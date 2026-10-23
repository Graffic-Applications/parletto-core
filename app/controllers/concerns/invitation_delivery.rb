# Emails organization invitations when mail is configured. Without SMTP the
# invitation is still saved, and invitees join by signing up (or logging in)
# with the invited address, so the owner is told to share the sign-up link.
module InvitationDelivery
  extend ActiveSupport::Concern

  private

  # Returns true when the email was handed to the mailer.
  def deliver_invitation_email(invitation)
    return false unless ApplicationMailer.configured?

    OrganizationInvitationMailer.invitation_email(invitation).deliver_now
    true
  end

  def invitation_not_emailed_message(invitation)
    "#{ApplicationMailer::NOT_CONFIGURED_MESSAGE} No invitation email was sent. " \
      "Ask #{invitation.email} to sign up at #{signup_url(invitation_token: invitation.token)} (or log in) with that email address to join."
  end
end
