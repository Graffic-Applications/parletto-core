require "application_system_test_case"

# Capybara's reset between tests used to clear storage for the origin "*",
# which Chrome 158 rejects (PCORE-523). The SQLite test database hands out
# the same ids again, so whatever a test leaves in the browser must not reach
# the next one.
class SessionResetTest < ApplicationSystemTestCase
  test "resetting the session clears the app's cookies and local storage" do
    log_in_as users(:one)
    execute_script("localStorage.setItem('pcore-523', 'left over'); document.cookie = 'pcore523=left-over; path=/'")
    assert_equal "left over", evaluate_script("localStorage.getItem('pcore-523')")

    Capybara.reset_session!

    visit "/robots.txt"
    assert_nil evaluate_script("localStorage.getItem('pcore-523')")
    assert_not_includes page.driver.browser.manage.all_cookies.map { |cookie| cookie[:name] }, "pcore523"
    # The login's session cookie went too
    visit user_settings_path
    assert_current_path login_path
  end
end
