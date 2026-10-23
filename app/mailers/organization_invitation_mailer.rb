class OrganizationInvitationMailer < ApplicationMailer
  def invitation_email(invitation)
    @invitation = invitation
    @organization = invitation.organization

    # Check if user exists with this email
    user_exists = User.exists?(email: @invitation.email.downcase.strip)

    # Set appropriate URL based on whether user exists
    if user_exists
      @login_url = login_url
    else
      # The token lets them sign up when PARLETTO_SIGNUP=invite_only
      @login_url = signup_url(invitation_token: @invitation.token)
    end

    mail(
      to: @invitation.email,
      subject: "You're invited to join #{@organization.name} on Parletto"
    )
  end
end
