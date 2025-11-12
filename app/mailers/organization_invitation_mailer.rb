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
      @login_url = new_user_url
    end

    mail(
      to: @invitation.email,
      subject: "You're invited to join #{@organization.name} on Parletto"
    )
  end
end
