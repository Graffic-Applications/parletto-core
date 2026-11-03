require "application_system_test_case"

# PCORE-256: an admin opens Organization Settings → Insights from the settings
# nav and sees who posted, how much, and the busiest channels.
class InsightsSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("insights-system-owner@example.com", "Insights Admin")
    @member = create_user("insights-system-member@example.com", "Insights Member")
    @organization = create_organization("Insights System Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @busy = create_channel("insights-launch")
    ChannelMembership.find_or_create_by!(user: @user, channel: @busy)
    2.times { Message.create!(user: @user, channel: @busy, content: "<div>launch day</div>") }
  end

  test "an admin opens Insights from the settings nav" do
    log_in_as(@user)
    visit organization_organization_settings_audit_log_path(@organization)
    assert_text "Who joined, left, was removed or changed role"
    click_link "Insights"

    assert_text "which channels have gone quiet"
    assert_current_path organization_organization_settings_insights_path(@organization)
    assert_text "1 of 2"
    within("ol[aria-label='Top channels']") do
      assert_text "#insights-launch"
      assert_text "2 messages"
    end
  end
end
