require "application_system_test_case"

# PCORE-213: a member sets a custom status in Settings → About Me, and others
# see its emoji and text in the user popover.
class CustomStatusTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @olive = @user = create_user("status-olive@example.com", "Olive Status")
    @bruno = create_user("status-bruno@example.com", "Bruno Viewer")
    @organization = create_organization("Status Org")
    OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = Channel.create!(name: "status-room", kind: :public_channel, organization: @organization, created_by: @olive)
    [ @olive, @bruno ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
    Message.create!(user: @olive, channel: @channel, content: "<div>Status hello</div>")
  end

  test "a member sets a status and another sees it in the user popover" do
    log_in_as(@olive)
    visit user_settings_about_path

    within("section[aria-labelledby='custom-status-heading']") do
      assert_text "Set a status"
      click_button "On vacation"
      fill_in "What's your status?", with: "On vacation, back Monday"
      select "This week", from: "Clear after"
      click_button "Save status"
      assert_selector "[data-testid='current-status']", text: "On vacation, back Monday"
      assert_button "Clear status"
    end
    assert_equal "🌴", @olive.reload.status_emoji
    assert @olive.status_expires_at.future?

    using_session(:bruno) do
      log_in_as(@bruno)
      visit organization_organization_channel_path(@organization, @channel)
      assert_text "Status hello"

      find("div.w-9.h-9.cursor-pointer", text: "O").hover
      within("[data-testid='user-popover-status']") { assert_text "On vacation, back Monday" }
      assert_selector ".sr-only", text: "Status: On vacation, back Monday", visible: :all
    end
  end

  test "clear status removes it" do
    @olive.update!(status_emoji: "📅", status_text: "In a meeting", status_expires_at: 1.hour.from_now)
    log_in_as(@olive)
    visit user_settings_about_path

    within("section[aria-labelledby='custom-status-heading']") do
      assert_selector "[data-testid='current-status']", text: "In a meeting"
      click_button "Clear status"
      assert_no_selector "[data-testid='current-status']"
    end
    assert_nil @olive.reload.custom_status
  end
end
