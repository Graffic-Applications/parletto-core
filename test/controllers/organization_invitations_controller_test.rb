require "test_helper"

class OrganizationInvitationsControllerTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-organization-invitations@example.com", "Test User One")
    @organization = create_organization("Test Organization")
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

  test "should create invitation" do
    assert_difference "@organization.organization_invitations.count", 1 do
      post organization_organization_invitations_path(@organization), params: {
        organization_invitation: { email: "new@example.com" }
      }
    end

    assert_redirected_to organization_path(@organization)
    invitation = @organization.organization_invitations.last
    @created_objects << invitation if invitation
    assert_equal @user, invitation.invited_by
  end

  test "should require owner access" do
    user2 = create_user("test2-organization-invitations-controller@example.com", "Test User Two")
    org_membership = OrganizationMembership.create!(user: user2, organization: @organization, role: "member")
    @created_objects << org_membership
    log_in_as(user2)

    assert_no_difference "@organization.organization_invitations.count" do
      post organization_organization_invitations_path(@organization), params: {
        organization_invitation: { email: "new@example.com" }
      }
    end
  end

  test "should not create invitation with invalid email" do
    assert_no_difference "@organization.organization_invitations.count" do
      post organization_organization_invitations_path(@organization), params: {
        organization_invitation: { email: "invalid-email" }
      }
    end
  end
end
