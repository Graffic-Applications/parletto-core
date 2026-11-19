require "application_system_test_case"

# Settings → Notifications: "Email me about unread DMs and mentions when I'm
# away", on by default, saved as soon as it is ticked (AwayDigestJob)
class AwayDigestSettingTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("away-digest-setting@example.com", "Ada Away")
    @organization = create_organization("Away Org")
  end

  test "the away email is on by default and turns off and back on" do
    log_in_as(@user)
    visit user_settings_notifications_path

    checkbox = find_field("Email me about unread DMs and mentions when I'm away")
    assert checkbox.checked?

    checkbox.uncheck
    assert_text "No more emails about unread DMs and mentions"
    assert_field "Email me about unread DMs and mentions when I'm away", checked: false, disabled: false
    assert_not @user.reload.away_digest_enabled

    # Still off after a reload, as the server has it
    visit user_settings_notifications_path
    find_field("Email me about unread DMs and mentions when I'm away", checked: false).check
    assert_text "You'll get an email about unread DMs and mentions when you're away"
    assert_field "Email me about unread DMs and mentions when I'm away", checked: true, disabled: false
    assert @user.reload.away_digest_enabled
  end
end
