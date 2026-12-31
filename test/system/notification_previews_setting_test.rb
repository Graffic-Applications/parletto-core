require "application_system_test_case"

# Settings → Notifications: "Include a preview of the message in each
# notification" (PCORE-976), on by default, saved as soon as it is ticked.
# Off, the user's notifications leave out the message's text
# (NotificationPreview).
class NotificationPreviewsSettingTest < ApplicationSystemTestCase
  LABEL = "Include a preview of the message in each notification".freeze

  def setup
    @created_objects = []
    @user = create_user("previews-setting@example.com", "Ada Previews")
    @organization = create_organization("Previews Setting Org")
  end

  test "message previews are on by default and turn off and back on" do
    log_in_as(@user)
    visit user_settings_notifications_path

    checkbox = find_field(LABEL)
    assert checkbox.checked?

    checkbox.uncheck
    assert_text "Notifications won't include the message's text"
    assert_field LABEL, checked: false, disabled: false
    assert_not @user.reload.notification_previews

    # Still off after a reload, as the server has it
    visit user_settings_notifications_path
    find_field(LABEL, checked: false).check
    assert_text "Notifications will include a preview of the message"
    assert_field LABEL, checked: true, disabled: false
    assert @user.reload.notification_previews
  end
end
