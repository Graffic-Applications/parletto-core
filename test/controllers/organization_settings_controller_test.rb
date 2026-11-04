require "test_helper"
require "minitest/mock"

class OrganizationSettingsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-org-settings@example.com", "Test User One")
    @user2 = create_user("test2-org-settings@example.com", "Test User Two")
    @organization = create_organization("Test Organization")
    org_membership = OrganizationMembership.create!(user: @user2, organization: @organization, role: "member")
    @created_objects << org_membership
    log_in_as(@user)
  end

  test "should get server_settings" do
    get organization_organization_settings_details_path(@organization)
    assert_response :success
  end

  test "should require owner access for server_settings" do
    log_in_as(@user2)
    get organization_organization_settings_details_path(@organization)
    assert_redirected_to channels_path
  end

  test "should update server_settings" do
    patch organization_settings_details_path(@organization), params: {
      organization: { name: "Updated Name" }
    }

    assert_redirected_to organization_organization_settings_details_path(@organization)
    @organization.reload
    assert_equal "Updated Name", @organization.name
  end

  # PCORE-169: the page with "Leave organization" is for every member
  test "a member can open the membership settings page" do
    log_in_as(@user2)
    get organization_organization_settings_membership_path(@organization)
    assert_response :success
  end

  # PCORE-199
  test "an owner downloads the export as a JSON attachment named after the slug" do
    get organization_organization_settings_export_path(@organization)

    assert_response :success
    assert_equal "application/json", response.media_type
    assert_match(/\Aattachment;/, response.headers["Content-Disposition"])
    assert_includes response.headers["Content-Disposition"],
      %(filename="parletto-#{@organization.slug}-#{Date.current.iso8601}.json")
    body = JSON.parse(response.body)
    assert_equal @organization.slug, body["organization"]["slug"]
    assert_equal %w[audit_events bots channels custom_emojis members messages organization sidebar_sections user_groups], body.keys.sort
  end

  # PCORE-293
  test "downloading the export records one audit event that is not in the export itself" do
    assert_difference -> { @organization.audit_events.count }, 1 do
      get organization_organization_settings_export_path(@organization)
    end
    assert_response :success

    event = @organization.audit_events.sole
    assert_equal "organization_exported", event.action
    assert_equal @user, event.actor
    assert_nil event.target
    assert_equal({ "format" => "json" }, event.metadata)
    assert_empty JSON.parse(response.body)["audit_events"]
  end

  test "a member who is not an owner can't download the export" do
    log_in_as(@user2)

    assert_no_difference -> { AuditEvent.count } do
      get organization_organization_settings_export_path(@organization)
    end
    assert_redirected_to channels_path

    get organization_organization_settings_export_path(@organization), as: :json
    assert_response :forbidden
  end

  test "the export is limited to 3 every 10 minutes" do
    memory_store = ActiveSupport::Cache::MemoryStore.new
    OrganizationSettingsController.cache_store.stub(:increment, ->(*args, **kwargs) { memory_store.increment(*args, **kwargs) }) do
      3.times do
        get organization_organization_settings_export_path(@organization)
        assert_response :success
      end

      get organization_organization_settings_export_path(@organization)
      assert_redirected_to organization_organization_settings_details_path(@organization)
      assert_equal "Too many exports. Try again in a few minutes.", flash[:alert]
    end
  end

  test "should get members" do
    get organization_organization_settings_members_path(@organization)
    assert_response :success
  end

  test "should invite member" do
    assert_difference "@organization.organization_invitations.count", 1 do
      post organization_organization_settings_members_invite_path(@organization), params: {
        organization_invitation: { email: "new@example.com" }
      }
    end
    invitation = @organization.organization_invitations.last
    @created_objects << invitation if invitation

    assert_redirected_to organization_organization_settings_members_path(@organization)
  end

  test "invite member without SMTP configured saves the invitation and explains how to share it" do
    assert_no_emails do
      with_mail_not_configured do
        assert_difference "@organization.organization_invitations.count", 1 do
          post organization_organization_settings_members_invite_path(@organization), params: {
            organization_invitation: { email: "new@example.com" }
          }, as: :json
        end
      end
    end
    @created_objects << @organization.organization_invitations.last

    assert_response :success
    body = JSON.parse(response.body)
    assert_equal false, body["email_sent"]
    assert_match "Email is not configured on this server", body["message"]
    assert_includes body["message"], signup_url(invitation_token: @organization.organization_invitations.last.token)
  end

  test "invite member with SMTP configured emails the invitation" do
    assert_emails 1 do
      post organization_organization_settings_members_invite_path(@organization), params: {
        organization_invitation: { email: "new@example.com" }
      }, as: :json
    end
    @created_objects << @organization.organization_invitations.last

    body = JSON.parse(response.body)
    assert_equal true, body["email_sent"]
    assert_equal "Invitation sent to new@example.com!", body["message"]
  end

  test "resend invitation without SMTP configured explains how to share it" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "test@example.com")
    @created_objects << invitation

    assert_no_emails do
      with_mail_not_configured do
        post organization_organization_settings_resend_invitation_path(@organization, invitation_id: invitation.id), as: :json
      end
    end

    assert_response :success
    assert_equal false, JSON.parse(response.body)["email_sent"]
  end

  test "resend invitation still succeeds when SMTP delivery fails" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "test@example.com")
    @created_objects << invitation
    message = Object.new
    def message.deliver_now
      raise Net::OpenTimeout
    end

    OrganizationInvitationMailer.stub(:invitation_email, message) do
      post organization_organization_settings_resend_invitation_path(@organization, invitation_id: invitation.id)
    end

    assert_redirected_to organization_organization_settings_members_path(@organization)
    assert_match "The invitation email could not be sent.", flash[:notice]
  end

  test "should remove member" do
    assert_difference "@organization.organization_memberships.count", -1 do
      delete organization_organization_settings_remove_member_path(@organization, user_id: @user2.id)
    end

    assert_redirected_to organization_organization_settings_members_path(@organization)
  end

  test "should update member role" do
    patch organization_organization_settings_update_member_role_path(@organization, user_id: @user2.id), params: {
      role: "owner"
    }

    assert_redirected_to organization_organization_settings_members_path(@organization)
    @user2.organization_membership_for(@organization).reload
    assert @user2.organization_membership_for(@organization).owner?
  end

  test "should not remove last owner" do
    patch organization_organization_settings_update_member_role_path(@organization, user_id: @user.id), params: {
      role: "member"
    }

    assert_redirected_to organization_organization_settings_members_path(@organization)
    @user.organization_membership_for(@organization).reload
    assert @user.organization_membership_for(@organization).owner?
  end

  # PCORE-183: owning another organization used to make the owner count 2
  test "should not remove last owner who also owns another organization" do
    other_org = Organization.create!(name: "Second Organization")
    @created_objects << other_org
    @created_objects << OrganizationMembership.create!(user: @user, organization: other_org, role: "owner")

    patch organization_organization_settings_update_member_role_path(@organization, user_id: @user.id), params: {
      role: "member"
    }, as: :json

    assert_response :unprocessable_entity
    assert_equal [ "Cannot remove the last owner from the organization." ], JSON.parse(response.body)["errors"]
    assert @user.organization_membership_for(@organization).reload.owner?
  end

  test "should resend invitation" do
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    @created_objects << invitation

    post organization_organization_settings_resend_invitation_path(@organization, invitation_id: invitation.id)
    assert_redirected_to organization_organization_settings_members_path(@organization)
  end

  test "should rescind invitation" do
    invitation = OrganizationInvitation.create!(
      organization: @organization,
      invited_by: @user,
      email: "test@example.com"
    )
    @created_objects << invitation

    assert_difference "@organization.organization_invitations.count", -1 do
      delete organization_organization_settings_rescind_invitation_path(@organization, invitation_id: invitation.id)
    end

    assert_redirected_to organization_organization_settings_members_path(@organization)
  end
end
