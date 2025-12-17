require "test_helper"

class ApplicationSystemTestCase < ActionDispatch::SystemTestCase
  driven_by :selenium, using: :headless_chrome, screen_size: [ 1400, 1400 ]

  def log_in_as(user)
    visit "/login"
    fill_in "Email", with: user.email
    fill_in "Password", with: "password123"
    click_button "Login"

    # React flow logs in via fetch then navigates; wait for navigation.
    assert_no_text "Login to Parletto"
  end
end
