class OrganizationInvitationMailer < ApplicationMailer
  def invitation_email(invitation)
    @invitation = invitation
    @organization = invitation.organization
    # The invitation page: accept straight away when this browser is signed
    # in, or log in or sign up first (the token lets them sign up when
    # PARLETTO_SIGNUP=invite_only)
    @accept_url = invitation_url(@invitation.token)

    mail(
      to: @invitation.email,
      subject: "You're invited to join #{@organization.name} on Parletto"
    )
  end
end
