require "application_system_test_case"

# On a phone, About Me and Organization Details are long forms with Save at
# the end, so after editing a field near the top you had to scroll past the
# whole form to find it. Save now sticks to the bottom of the screen while the
# form is on screen, and stays disabled until something changes (PCORE-772).
class SettingsStickySaveTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390
  # A 390x844 phone with the keyboard up
  HEIGHT = 460
  BAR = "[data-testid='settings-save-bar']".freeze

  def setup
    @created_objects = []
    @user = create_user("sticky-save@example.com", "Sticky Saver")
    @user.update!(time_zone: "Europe/Madrid")
    @organization = create_organization("Sticky Save Org")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "on a phone, About Me saves a new name without scrolling" do
    emulate_phone
    visit user_settings_about_path
    assert_selector "main", style: { transform: "none" }, wait: 10
    assert_button "Save Changes", disabled: true

    fill_in "Display Name", with: "Sticky Renamed"
    save = find_button("Save Changes", disabled: false)
    assert_on_screen save
    save.click
    assert_text "Profile updated successfully"
    assert_equal "Sticky Renamed", @user.reload.name
    assert_button "Save Changes", disabled: true

    # Past the form, the bar settles back above the sections that follow
    find("#delete-account-heading").scroll_to(:center)
    after_form = evaluate_script("arguments[0].closest('form').nextElementSibling", find(BAR).native)
    assert_operator bottom_of(find(BAR)), :<=, top_of(after_form)
  end

  test "on a phone, Organization Details saves a new name without scrolling" do
    emulate_phone
    visit organization_organization_settings_details_path(@organization)
    assert_selector "main", style: { transform: "none" }, wait: 10
    assert_button "Save Changes", disabled: true

    fill_in "name", with: "Sticky Org Renamed"
    save = find_button("Save Changes", disabled: false)
    assert_on_screen save
    save.click
    assert_text "Organization settings updated successfully!"
    assert_equal "Sticky Org Renamed", @organization.reload.name
    assert_button "Save Changes", disabled: true
  end

  test "on a desktop Save stays at the end of the form" do
    cdp("Emulation.setDeviceMetricsOverride", width: 1280, height: 600, deviceScaleFactor: 1, mobile: false)
    visit user_settings_about_path
    assert_selector "main", style: { transform: "none" }, wait: 10
    assert_equal "static", evaluate_script("getComputedStyle(arguments[0]).position", find(BAR).native)
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def emulate_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: HEIGHT, deviceScaleFactor: 3, mobile: true)
  end

  # In the viewport as the page stands: nothing has been scrolled
  def assert_on_screen(element)
    rect = evaluate_script("arguments[0].getBoundingClientRect().toJSON()", element.native)
    assert_operator rect["top"], :>=, 0, "Save is above the screen: #{rect.inspect}"
    assert_operator rect["bottom"], :<=, HEIGHT, "Save is below the screen: #{rect.inspect}"
    # Not covered by anything either
    assert evaluate_script(
      "arguments[0].contains(document.elementFromPoint(arguments[1], arguments[2]))",
      element.native, rect["left"] + rect["width"] / 2, rect["top"] + rect["height"] / 2
    ), "Save is covered"
  end

  def top_of(element)
    evaluate_script("arguments[0].getBoundingClientRect().top", element.native)
  end

  def bottom_of(element)
    evaluate_script("arguments[0].getBoundingClientRect().bottom", element.native)
  end
end
