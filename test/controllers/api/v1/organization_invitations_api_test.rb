require "test_helper"
require "minitest/mock"

# The members settings page invites and resends through these API endpoints.
class Api::V1::OrganizationInvitationsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test-invitations-api@example.com", "Test User")
    @organization = create_organization("Invitations API Org")
    log_in_as(@user)
  end

  test "invite member emails the invitation when SMTP is configured" do
    assert_emails 1 do
      post invite_member_api_v1_organization_path(@organization),
        params: { organization_invitation: { email: "invitee@example.com" } }, as: :json
    end
    @created_objects << @organization.organization_invitations.last

    body = JSON.parse(response.body)
    assert_equal true, body["email_sent"]
    assert_equal "Invitation sent to invitee@example.com!", body["message"]
    assert_equal true, body["invitation"]["emailed"]
    assert_equal true, @organization.organization_invitations.last.emailed
  end

  test "invite member without SMTP configured saves the invitation and does not fail" do
    assert_no_emails do
      with_mail_not_configured do
        assert_difference "@organization.organization_invitations.count", 1 do
          post invite_member_api_v1_organization_path(@organization),
            params: { organization_invitation: { email: "invitee@example.com" } }, as: :json
        end
      end
    end
    @created_objects << @organization.organization_invitations.last

    assert_response :success
    body = JSON.parse(response.body)
    assert_equal false, body["email_sent"]
    assert_match "Email is not configured on this server", body["message"]
    assert_match "open #{invitation_url(@organization.organization_invitations.last.token)} and log in or sign up", body["message"]
    assert_equal false, body["invitation"]["emailed"]
    assert_equal false, @organization.organization_invitations.last.emailed
  end

  test "resend without SMTP configured still extends the invitation" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "invitee@example.com", expires_at: 1.day.ago)
    @created_objects << invitation

    assert_no_emails do
      with_mail_not_configured do
        post resend_invitation_api_v1_organization_path(@organization, invitation_id: invitation.id), as: :json
      end
    end

    assert_response :success
    assert_equal false, JSON.parse(response.body)["email_sent"]
    assert invitation.reload.expires_at > 6.days.from_now
  end

  test "without SMTP, owners get each pending invitation's sign-up link" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "invitee@example.com")
    expired = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "late@example.com", expires_at: 1.day.ago)
    @created_objects.push(invitation, expired)

    with_mail_not_configured do
      get members_api_v1_organization_path(@organization), as: :json
    end

    assert_response :success
    body = JSON.parse(response.body)
    assert_equal [ invitation_url(invitation.token) ], body["pending_invitations"].map { |i| i["signup_url"] }
    assert_nil body["expired_invitations"].first["signup_url"]
  end

  test "invite member without SMTP returns the sign-up link with the invitation" do
    with_mail_not_configured do
      post invite_member_api_v1_organization_path(@organization),
        params: { organization_invitation: { email: "invitee@example.com" } }, as: :json
    end
    invitation = @organization.organization_invitations.last
    @created_objects << invitation

    assert_equal invitation_url(invitation.token), JSON.parse(response.body)["invitation"]["signup_url"]
  end

  test "with SMTP configured, owners still get each pending invitation's sign-up link" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "invitee@example.com")
    @created_objects << invitation

    get members_api_v1_organization_path(@organization), as: :json

    assert_response :success
    assert_equal invitation_url(invitation.token), JSON.parse(response.body)["pending_invitations"].first["signup_url"]
  end

  test "invite member saves the invitation and returns the sign-up link when SMTP delivery fails" do
    with_failing_delivery do
      assert_difference "@organization.organization_invitations.count", 1 do
        post invite_member_api_v1_organization_path(@organization),
          params: { organization_invitation: { email: "invitee@example.com" } }, as: :json
      end
    end
    invitation = @organization.organization_invitations.last
    @created_objects << invitation

    assert_response :success
    body = JSON.parse(response.body)
    assert_equal true, body["success"]
    assert_equal false, body["email_sent"]
    assert_match "The invitation email could not be sent.", body["message"]
    assert_no_match "Email is not configured", body["message"]
    assert_match "open #{invitation_url(invitation.token)} and log in or sign up", body["message"]
    assert_equal invitation_url(invitation.token), body["invitation"]["signup_url"]
    assert_equal false, body["invitation"]["emailed"]
    assert_equal false, invitation.reload.emailed
  end

  test "resend still extends the invitation when SMTP delivery fails" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "invitee@example.com", expires_at: 1.day.ago)
    @created_objects << invitation

    with_failing_delivery do
      post resend_invitation_api_v1_organization_path(@organization, invitation_id: invitation.id), as: :json
    end

    assert_response :success
    body = JSON.parse(response.body)
    assert_equal false, body["email_sent"]
    assert_match "The invitation email could not be sent.", body["message"]
    assert invitation.reload.expires_at > 6.days.from_now
  end

  test "a failed resend keeps the earlier email on record" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "invitee@example.com", expires_at: 1.day.ago, emailed: true)
    @created_objects << invitation

    with_mail_not_configured do
      post resend_invitation_api_v1_organization_path(@organization, invitation_id: invitation.id), as: :json
    end
    assert_equal true, invitation.reload.emailed

    with_failing_delivery do
      post resend_invitation_api_v1_organization_path(@organization, invitation_id: invitation.id), as: :json
    end
    assert_equal true, invitation.reload.emailed
  end

  test "resending an invitation that was not emailed records the email once SMTP works" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "invitee@example.com", emailed: false)
    @created_objects << invitation

    assert_emails 1 do
      post resend_invitation_api_v1_organization_path(@organization, invitation_id: invitation.id), as: :json
    end

    assert_equal true, JSON.parse(response.body)["email_sent"]
    assert_equal true, invitation.reload.emailed
  end

  test "the members list says whether each invitation was emailed" do
    emailed = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "emailed@example.com", emailed: true)
    not_emailed = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "not-emailed@example.com", emailed: false)
    unknown = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "before@example.com")
    expired = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "late@example.com", expires_at: 1.day.ago, emailed: false)
    @created_objects.push(emailed, not_emailed, unknown, expired)

    get members_api_v1_organization_path(@organization), as: :json

    body = JSON.parse(response.body)
    pending = body["pending_invitations"].to_h { |i| [ i["email"], i ] }
    assert_equal true, pending["emailed@example.com"]["emailed"]
    assert_equal false, pending["not-emailed@example.com"]["emailed"]
    assert pending["before@example.com"].key?("emailed")
    assert_nil pending["before@example.com"]["emailed"]
    assert_equal false, body["expired_invitations"].first["emailed"]
  end

  test "members who are not owners never see an invitation token" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "invitee@example.com")
    @created_objects << invitation
    member = create_user("test-invitations-member@example.com", "Member")
    @created_objects << OrganizationMembership.create!(user: member, organization: @organization, role: "member")
    delete session_path
    log_in_as(member)

    with_mail_not_configured do
      get members_api_v1_organization_path(@organization), as: :json
      assert_response :forbidden
      assert_not_includes response.body, invitation.token

      post invite_member_api_v1_organization_path(@organization),
        params: { organization_invitation: { email: "other@example.com" } }, as: :json
      assert_response :forbidden
      assert_not_includes response.body, "invitation_token"
    end
  end

  test "members who are not owners are still forbidden from inviting when SMTP delivery fails" do
    member = create_user("test-invitations-member@example.com", "Member")
    @created_objects << OrganizationMembership.create!(user: member, organization: @organization, role: "member")
    delete session_path
    log_in_as(member)

    with_failing_delivery do
      assert_no_difference "OrganizationInvitation.count" do
        post invite_member_api_v1_organization_path(@organization),
          params: { organization_invitation: { email: "other@example.com" } }, as: :json
      end
    end

    assert_response :forbidden
    assert_not_includes response.body, "invitation_token"
  end

  private

  # The SMTP server rejects the login, as SendGrid does once its credits run out.
  def with_failing_delivery(&block)
    message = Object.new
    def message.deliver_now
      raise Net::SMTPAuthenticationError.new("451 Authentication failed: Maximum credits exceeded")
    end
    OrganizationInvitationMailer.stub(:invitation_email, message, &block)
  end
end
