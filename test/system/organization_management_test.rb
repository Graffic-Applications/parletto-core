require "application_system_test_case"

class OrganizationManagementTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-organization-management@example.com", "Test User One")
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

  test "user can create organization" do
    visit new_organization_path
    # Would need to fill in form
    # For now, test via controller
    assert_difference "Organization.count", 1 do
      post organizations_path, params: { organization: { name: "New Organization" } }
    end
    org = Organization.last
    @created_objects << org if org
    general_channel = org.channels.find_by(name: "General") if org
    @created_objects << general_channel if general_channel
  end

  test "user can invite members" do
    org = create_organization("Test Organization")

    visit organization_organization_settings_members_path(org)
    # Would need to fill in invitation form
    # For now, test via controller
    assert_difference "org.organization_invitations.count", 1 do
      post organization_organization_settings_members_invite_path(org), params: {
        organization_invitation: { email: "new@example.com" }
      }
    end
    invitation = org.organization_invitations.last
    @created_objects << invitation if invitation
  end

  test "user can manage settings" do
    org = create_organization("Test Organization")

    visit organization_organization_settings_details_path(org)
    # Would need to fill in settings form
    # For now, test via controller
    patch organization_settings_details_path(org), params: {
      organization: { name: "Updated Name" }
    }

    org.reload
    assert_equal "Updated Name", org.name
  end

  test "user can switch organizations" do
    org1 = create_organization("Test Organization One")
    org2 = create_organization("Test Organization Two")
    org_membership = OrganizationMembership.create!(user: @user, organization: org2, role: "member")
    @created_objects << org_membership

    visit channels_path
    # Would need to find organization switcher
    # For now, test via controller
    patch switch_organization_path(org2)

    assert_equal org2.id, session[:current_organization_id]
  end
end
