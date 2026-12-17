require "application_system_test_case"

# An admin opens Organization Settings → Analytics from the settings
# nav and sees active members, messages per day, the busiest channels and files.
class AnalyticsSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("analytics-system-owner@example.com", "Analytics Admin")
    @member = create_user("analytics-system-member@example.com", "Analytics Member")
    @organization = create_organization("Analytics System Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @busy = create_channel("analytics-launch")
    ChannelMembership.find_or_create_by!(user: @user, channel: @busy)
    2.times { Message.create!(user: @user, channel: @busy, content: "<div>launch day</div>") }
  end

  test "an admin opens Analytics from the settings nav" do
    log_in_as(@user)
    visit organization_organization_settings_audit_log_path(@organization)
    assert_text "Who joined, left, was removed or changed role"
    click_link "Analytics"

    assert_text "Counts only, never what anyone wrote"
    assert_current_path organization_organization_settings_analytics_path(@organization)
    within("dl[aria-label='Members']") { assert_text "1 of 2" }
    assert_selector "[data-testid='analytics-day']", count: Organization::Analytics::DAYS
    within("ul[aria-label='Legend']") { assert_text "Public channels" }
    within("ol[aria-label='Top channels']") do
      assert_text "#analytics-launch"
      assert_text "2 messages"
    end
    within("dl[aria-label='Files']") { assert_text "Storage used" }
    assert_no_text "launch day"
  end
end
