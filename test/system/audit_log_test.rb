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

  # PCORE-289
  test "an admin picks Security and sees only the two-factor and password rows" do
    now = Time.current
    AuditEvent.create!(organization: @organization, actor: @user, action: "member_removed", target: @member, created_at: now - 4.minutes)
    AuditEvent.create!(organization: @organization, actor: @user, action: "two_factor_required", created_at: now - 3.minutes)
    AuditEvent.create!(organization: @organization, actor: @user, action: "message_retention_changed", metadata: { from: nil, to: 30 }, created_at: now - 2.minutes)
    AuditEvent.create!(organization: @organization, actor: @member, action: "password_changed", created_at: now - 1.minute)

    log_in_as(@user)
    visit organization_organization_settings_audit_log_path(@organization)
    within("ul[aria-label='Audit log']") { assert_text "Audit Admin set message retention to 30 days" }

    select "Security", from: "Kind"
    within("ul[aria-label='Audit log']") do
      assert_text "Removed Rita changed their password"
      assert_text "Audit Admin required two-factor sign-in"
      assert_no_text "message retention"
      assert_no_text "removed Removed Rita"
      assert_selector "li", count: 2
    end
    assert_current_path(/kind=security/)

    select "Removed Rita", from: "Member"
    within("ul[aria-label='Audit log']") do
      assert_text "Removed Rita changed their password"
      assert_selector "li", count: 1
    end
    assert_current_path(/kind=security&actor_id=#{@member.id}/)

    select "Channels", from: "Kind"
    assert_text "No events of this kind yet."
  end
end
