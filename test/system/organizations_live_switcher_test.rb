require "application_system_test_case"

# The organizations switcher of a page left open (a phone, another tab)
# keeps up with organizations created, joined or left elsewhere, without a
# reload: the server pushes organizations_changed to every tab and device of
# the user, which refetch the list (PCORE-651).
class OrganizationsLiveSwitcherTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("live-switcher-ada@example.com", "Ada Switcher")
    @home = @organization = create_organization("Switcher Home Org")
    @owner = create_user("live-switcher-otto@example.com", "Otto Owner")
    @shared = Organization.create!(name: "Switcher Shared Org")
    @created_objects << @shared
    OrganizationMembership.create!(user: @owner, organization: @shared, role: "owner")
    @user_in_shared = OrganizationMembership.create!(user: @user, organization: @shared, role: "member")
  end

  test "an organization created in one browser appears in the other's switcher without a reload" do
    using_session(:phone) do
      log_in_as(@user)
      await_cable_subscription { visit "/organizations/#{@home.id}" }
      remove_cable_connects_script
      assert_selector "button[title='Switcher Shared Org']"
      assert_no_selector "button[title='Switcher Brand New Org']"
      execute_script("window.__notReloaded = true")
    end

    log_in_as(@user)
    visit onboarding_organizations_create_path
    fill_in "Organization Name", with: "Switcher Brand New Org"
    click_button "Create Organization"
    assert_current_path %r{\A/organizations/\d+}
    @created_objects << Organization.find_by!(name: "Switcher Brand New Org")

    using_session(:phone) do
      assert_selector "button[title='Switcher Brand New Org']"
      assert evaluate_script("window.__notReloaded"), "the page should not have reloaded"
      assert_current_path "/organizations/#{@home.id}"
    end
  end

  test "removed from the open organization elsewhere, the page leaves it with the toast" do
    @user.update_column(:last_organization_id, @home.id)
    log_in_as(@user)
    await_cable_subscription { visit "/organizations/#{@shared.id}" }
    assert_selector "button[title='Switcher Shared Org']"
    execute_script("window.__notReloaded = true")

    # The owner removes them on their own device
    @user_in_shared.destroy!

    assert_text "You're no longer a member of that organization"
    assert_current_path "/organizations/#{@home.id}"
    assert_no_selector "button[title='Switcher Shared Org']"
    assert evaluate_script("window.__notReloaded"), "the page should not have reloaded"
  end
end
