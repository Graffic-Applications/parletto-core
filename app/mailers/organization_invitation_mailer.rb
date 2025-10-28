class OrganizationInvitationMailer < ApplicationMailer
  def invitation_email(invitation)
    @invitation = invitation
    @organization = invitation.organization
    @invitation_url = invitation_url(invitation.token)

    mail(
      to: @invitation.email,
      subject: "You're invited to join #{@organization.name} on Chat App"
    )
  end
end
