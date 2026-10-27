require "application_system_test_case"

# PCORE-169: a member leaves an organization from its settings and lands in
# another organization they belong to.
class LeaveOrganizationTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("leave-org-owner@example.com", "Owner")
    @organization = create_organization("Leaving Org")
    @other_organization = create_organization("Staying Org")
    @member = create_user("leave-org-member@example.com", "Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @member, organization: @other_organization, role: "member")
  end

  test "a member leaves from the organization settings and lands in their other organization" do
    log_in_as(@member)
    visit organization_organization_root_path(@organization)
    find("a[title='Organization Settings']").click

    assert_current_path organization_organization_settings_membership_path(@organization)
    click_button "Leave organization"
    within("[role=dialog]") do
      assert_text "Leave Leaving Org?"
      click_button "Leave organization"
    end

    assert_current_path organization_organization_root_path(@other_organization)
    assert_not @member.member_of?(@organization)
    assert_not ChannelMembership.exists?(user: @member, channel: @organization.channels)
    assert @member.member_of?(@other_organization)
  end
end
