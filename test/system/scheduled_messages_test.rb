require "application_system_test_case"

# PCORE-219: "Send later" from the composer schedules the message instead of
# sending it, the "1 scheduled message" notice above the composer opens the
# list, and cancelling it there means it never posts.
class ScheduledMessagesSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @user = create_user("scheduled-system@example.com", "Scheduled System")
    @organization = create_organization("Scheduled Org")
    @channel = create_channel("scheduled-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  test "schedules a message from the composer, sees the notice, and cancels it" do
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }

    composer = find(COMPOSER)
    composer.click
    composer.send_keys("Release notes are up")
    click_button "Send later"
    find("[role='menuitem']", text: "In 1 hour").click

    assert_text "Scheduled for"
    assert_selector COMPOSER, exact_text: ""
    scheduled = ScheduledMessage.sole
    assert_equal [ @user, @channel ], [ scheduled.user, scheduled.channel ]
    assert_includes scheduled.content, "Release notes are up"
    assert_in_delta 1.hour.from_now, scheduled.send_at, 1.minute
    assert_no_selector "#messages", text: "Release notes are up"

    click_button "1 scheduled message"
    within("[role='dialog']") do
      within("[aria-label='Scheduled messages']") do
        assert_selector "li", text: "Release notes are up"
        click_button "Cancel message"
      end
      assert_text "No scheduled messages."
    end

    assert scheduled.reload.cancelled_at.present?
    find("[role='dialog'] button", text: "Close").click
    assert_no_button "1 scheduled message"

    # Its time comes and goes without a post
    travel 61.minutes do
      SendScheduledMessagesJob.perform_now(scheduled)
    end
    assert_equal 0, @channel.messages.count
  end
end
