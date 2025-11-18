require "test_helper"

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

  def teardown
    # Clean up in reverse order of dependencies
    @created_objects.reverse.each do |obj|
      next unless obj
      begin
        if obj.persisted?
          obj.reload
          obj.destroy
        end
      rescue ActiveRecord::RecordNotFound, ActiveRecord::RecordNotDestroyed, ActiveRecord::InvalidForeignKey
        # Object already destroyed or has dependent records - ignore
      end
    end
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
