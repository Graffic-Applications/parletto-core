class OrganizationInvitationMailer < ApplicationMailer
  def invitation_email(invitation)
    @invitation = invitation
    @organization = invitation.organization
    @login_url = login_url

    mail(
      to: @invitation.email,
      subject: "You're invited to join #{@organization.name} on Parletto"
    )
  end
end
