require "application_system_test_case"

# PCORE-233: an admin removes a member on the Members page and sees it in
# Organization Settings → Audit log.
class AuditLogSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("audit-system-owner@example.com", "Audit Admin")
    @member = create_user("audit-system-member@example.com", "Removed Rita")
    @organization = create_organization("Audit System Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
  end

  test "an admin removes a member and sees the entry in the audit log" do
    log_in_as(@user)
    visit organization_organization_settings_members_path(@organization)
    assert_text "Removed Rita"
    find("button[aria-label='Actions for Removed Rita']").click
    click_button "Remove Member"
    within("[role='dialog']") { click_button "Remove Member" }
    assert_no_text "Removed Rita"
    assert_not @member.member_of?(@organization)

    visit organization_organization_settings_audit_log_path(@organization)
    assert_text "Who joined, left, was removed or changed role"
    within("ul[aria-label='Audit log']") do
      assert_text "Audit Admin removed Removed Rita"
    end
  end
end
