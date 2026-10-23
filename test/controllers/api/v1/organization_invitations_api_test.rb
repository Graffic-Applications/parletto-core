require "test_helper"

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
    assert_match "sign up at #{signup_url}", body["message"]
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
    assert_equal [ signup_url(invitation_token: invitation.token) ], body["pending_invitations"].map { |i| i["signup_url"] }
    assert_nil body["expired_invitations"].first["signup_url"]
  end

  test "invite member without SMTP returns the sign-up link with the invitation" do
    with_mail_not_configured do
      post invite_member_api_v1_organization_path(@organization),
        params: { organization_invitation: { email: "invitee@example.com" } }, as: :json
    end
    invitation = @organization.organization_invitations.last
    @created_objects << invitation

    assert_equal signup_url(invitation_token: invitation.token), JSON.parse(response.body)["invitation"]["signup_url"]
  end

  test "with SMTP configured, invitations carry no sign-up link" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "invitee@example.com")
    @created_objects << invitation

    get members_api_v1_organization_path(@organization), as: :json

    assert_response :success
    assert_not JSON.parse(response.body)["pending_invitations"].first.key?("signup_url")
    assert_not_includes response.body, invitation.token
  end

  test "without SMTP, members who are not owners never see an invitation token" do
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
end
