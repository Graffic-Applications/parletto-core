require "application_system_test_case"

class FirstRunTest < ApplicationSystemTestCase
  test "a fresh install sets up the admin and workspace from /" do
    empty_database

    visit "/"

    assert_selector "h1", text: "Set up Parletto"
    take_screenshot if ENV["FIRST_RUN_SCREENSHOT"]
    fill_in "organization_name", with: "Acme"
    fill_in "name", with: "Ada Admin"
    fill_in "email", with: "ada@example.com"
    fill_in "password", with: "parletto-demo-42"
    fill_in "password_confirmation", with: "parletto-demo-42"
    click_button "Create admin and workspace"

    assert_current_path %r{\A/organizations/\d+}
    assert_text "General"
    assert_current_path "/organizations/#{Organization.find_by!(name: "Acme").id}/home"
    assert_text "Get started"
    take_screenshot if ENV["FIRST_RUN_SCREENSHOT"]
    assert_equal "owner", User.find_by!(email: "ada@example.com").organization_memberships.sole.role
  end

  # A phone's organization root is the channel list, so the admin used to land
  # there and not see the "Get started" card until they tapped Home
  test "on a phone the admin lands on the dashboard with the Get started card" do
    empty_database
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)

    visit "/"
    fill_in "organization_name", with: "Acme"
    fill_in "name", with: "Ada Admin"
    fill_in "email", with: "ada@example.com"
    fill_in "password", with: "parletto-demo-42"
    fill_in "password_confirmation", with: "parletto-demo-42"
    click_button "Create admin and workspace"

    assert_current_path %r{\A/organizations/\d+/home\z}
    assert_text "Get started"
    assert_selector "button[aria-label='Back to channels']"
  ensure
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
