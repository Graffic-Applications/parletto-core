require "application_system_test_case"

# Light, Dark or Match system in Settings → Appearance. The choice
# applies at once, is saved per user, and the dark class is on <html> again
# after a reload. Match system follows prefers-color-scheme as it changes.
class ThemeTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("theme@example.com", "Theo Theme")
    create_organization("Theme Org")
  end

  test "choosing Dark puts the dark class on <html> and survives a reload" do
    emulate_color_scheme("light")
    log_in_as(@user)
    visit user_settings_appearance_path
    assert_checked_field "Match system"
    assert_selector "html:not(.dark)"

    choose "Dark"
    assert_selector "html.dark"
    assert_checked_field "Dark"
    wait_for_theme("dark")

    page.refresh
    assert_selector "html.dark[data-theme='dark']"
    assert_checked_field "Dark"
    assert_selector "meta[name='color-scheme'][content='dark']", visible: :all
    assert_equal "rgb(26, 23, 27)", page.evaluate_script("getComputedStyle(document.documentElement).backgroundColor")

    choose "Light"
    assert_selector "html:not(.dark)"
    assert_selector "meta[name='color-scheme'][content='light']", visible: :all
    assert_equal "rgb(255, 255, 255)", page.evaluate_script("getComputedStyle(document.documentElement).backgroundColor")
    wait_for_theme("light")
  ensure
    emulate_color_scheme(nil)
  end

  test "Match system follows the system's color scheme live" do
    emulate_color_scheme("light")
    log_in_as(@user)
    visit user_settings_appearance_path
    assert_checked_field "Match system"
    assert_selector "html:not(.dark)"

    emulate_color_scheme("dark")
    assert_selector "html.dark"
    emulate_color_scheme("light")
    assert_selector "html:not(.dark)"

    # An explicit Light ignores the system
    choose "Light"
    wait_for_theme("light")
    emulate_color_scheme("dark")
    page.refresh
    assert_checked_field "Light"
    assert_selector "html:not(.dark)"
  ensure
    emulate_color_scheme(nil)
  end

  private

  def wait_for_theme(theme)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until @user.reload.theme == theme
    end
  end

  # Headless Chrome follows the OS, so tests pin the scheme. The test Chrome
  # is reused, so they put it back afterwards.
  def emulate_color_scheme(scheme)
    features = scheme ? [ { name: "prefers-color-scheme", value: scheme } ] : []
    page.driver.browser.execute_cdp("Emulation.setEmulatedMedia", features: features)
  end
end
