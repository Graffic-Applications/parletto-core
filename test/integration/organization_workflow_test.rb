require "test_helper"

class OrganizationWorkflowTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("test1-organization-workflow@example.com", "Test User One")
    @user2 = create_user("test2-organization-workflow@example.com", "Test User Two")
    log_in_as @user
  end

  def teardown
    # Clean up in reverse order of dependencies
    # This ensures children are destroyed before parents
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

  test "user creates organization" do
    assert_difference "Organization.count", 1 do
      post organizations_path, params: { organization: { name: "New Organization" } }
    end

    org = Organization.last
    @created_objects << org
    assert org.organization_memberships.exists?(user: @user, role: "owner")
    assert_equal org.id, session[:current_organization_id]
  end

  test "user invites member to organization" do
    org = create_organization("Test Organization")
    @created_objects << org

    assert_difference "org.organization_invitations.count", 1 do
      post organization_organization_settings_members_invite_path(org), params: {
        organization_invitation: { email: "new@example.com" }
      }
    end

    invitation = org.organization_invitations.last
    @created_objects << invitation if invitation
  end

  test "user switches organizations" do
    org1 = create_organization("Test Organization One")
    org2 = create_organization("Test Organization Two")
    @created_objects << org1 << org2

    patch switch_organization_path(org2)
    assert_equal org2.id, session[:current_organization_id]
  end

  test "user manages organization settings" do
    org = create_organization("Test Organization")
    @created_objects << org

    patch organization_settings_details_path(org), params: {
      organization: { name: "Updated Name" }
    }

    org.reload
    assert_equal "Updated Name", org.name
  end
end
