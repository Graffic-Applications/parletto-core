require "application_system_test_case"

# Settings → Appearance → Time format (PCORE-724): 12-hour, 24-hour or
# Auto (the device's locale), saved on the user, and the message times
# follow it.
class TimeFormatTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("time-format@example.com", "Tim Format")
    @organization = create_organization("Time Format Org")
    @channel = create_channel("time-format-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    # Today at 3:07 PM in the browser's zone, which is this machine's
    @message = Message.create!(user: @user, channel: @channel, content: "<div>Teatime</div>",
                               created_at: Time.now.change(hour: 15, min: 7))
  end

  test "flipping 12-hour and 24-hour changes the message times, and Auto clears it" do
    log_in_as(@user)
    visit user_settings_appearance_path
    assert_checked_field "Auto"

    choose "12-hour"
    wait_for_time_format("12h")
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "article[aria-label='Tim Format, today at 3:07 PM']", text: "Teatime"

    visit user_settings_appearance_path
    choose "24-hour"
    assert_checked_field "24-hour"
    wait_for_time_format("24h")
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "article[aria-label='Tim Format, today at 15:07']", text: "Teatime"
    assert_no_text "3:07 PM"

    # Still 24-hour after a reload
    page.refresh
    assert_selector "article[aria-label='Tim Format, today at 15:07']"

    visit user_settings_appearance_path
    assert_checked_field "24-hour"
    choose "Auto"
    wait_for_time_format(nil)
  end

  private

  def wait_for_time_format(format)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until @user.reload.time_format == format
    end
  end
end
