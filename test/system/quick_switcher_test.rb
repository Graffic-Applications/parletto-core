require "application_system_test_case"

# PCORE-190: Ctrl/Cmd+K opens the channel search from anywhere in the app,
# and Enter jumps to the best match.
class QuickSwitcherTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("quick-switcher@example.com", "Quinn Switcher")
    @organization = create_organization("Switcher Org")
    @general = create_channel("general-chatter")
    @target = create_channel("design-reviews")
    [ @general, @target ].each { |channel| ChannelMembership.create!(user: @user, channel: channel) }
    log_in_as(@user)
  end

  test "Ctrl+K, a channel name and Enter open that channel" do
    visit organization_organization_channel_path(@organization, @general)
    assert_selector "trix-editor"
    assert_text "general-chatter"

    find("body").send_keys([ :control, "k" ])
    input = find("input[role=combobox]")
    assert_equal input, page.active_element

    input.send_keys("design-rev", :enter)

    assert_current_path organization_organization_channel_path(@organization, @target)
  end
end
