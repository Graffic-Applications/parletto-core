require "application_system_test_case"

# PCORE-273: a member signs out another session from "Where you're signed in"
# in Settings → About Me.
class SignedInSessionsSystemTest < ApplicationSystemTestCase
  SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 " \
    "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("signed-in-sessions@example.com", "Signed In")
  end

  test "member signs out a second session from the list" do
    phone = @user.sessions.create!(user_agent: SAFARI_IPHONE, ip_address: "198.51.100.7", last_seen_at: 2.days.ago)
    log_in_as(@user)
    visit user_settings_about_path

    assert_text "Where you're signed in"
    assert_selector "[data-testid='signed-in-session']", count: 2
    within "[data-testid='signed-in-session']", text: "This device" do
      assert_text "Last seen within the last hour"
      assert_no_button "Sign out"
    end
    within "[data-testid='signed-in-session']", text: "Safari on iPhone" do
      assert_text "198.51.100.7"
      assert_text "Last seen 2 days ago"
    end

    find("button[aria-label='Sign out Safari on iPhone']").click

    assert_text "Signed out Safari on iPhone"
    assert_selector "[data-testid='signed-in-session']", count: 1
    assert_no_text "198.51.100.7"
    assert_no_button "Sign out all other sessions"
    assert_not Session.exists?(phone.id)
    assert_equal 1, @user.sessions.count
  end
end
