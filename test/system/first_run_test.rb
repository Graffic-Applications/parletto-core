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
    assert_current_path "/organizations/#{Organization.find_by!(name: "Acme").id}"
    take_screenshot if ENV["FIRST_RUN_SCREENSHOT"]
    assert_equal "owner", User.find_by!(email: "ada@example.com").organization_memberships.sole.role
  end
end
