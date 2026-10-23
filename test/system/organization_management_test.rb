require "application_system_test_case"

class OrganizationManagementTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("test1-organization-management@example.com", "Test User One")
  end

  test "user can create organization" do
    log_in_as(@user)

    visit onboarding_organizations_create_path
    fill_in "Organization Name", with: "New Organization"
    click_button "Create Organization"

    assert_current_path %r{\A/organizations/\d+}
    organization = Organization.find_by!(name: "New Organization")
    assert_current_path %r{\A/organizations/#{organization.id}}
    assert organization.organization_memberships.exists?(user: @user, role: "owner")
  end

  test "user can invite members" do
    organization = create_organization("Test Organization")
    log_in_as(@user)

    visit organization_organization_settings_members_path(organization)
    fill_in "email", with: "new@example.com"
    click_button "Send Invitation"

    assert_text "new@example.com"
    assert organization.organization_invitations.exists?(email: "new@example.com")
  end

  test "user can manage settings" do
    organization = create_organization("Test Organization")
    log_in_as(@user)

    visit organization_organization_settings_details_path(organization)
    fill_in "name", with: "Updated Name"
    click_button "Save Changes"

    assert_text "Organization settings updated successfully!"
    assert_equal "Updated Name", organization.reload.name
  end
end
