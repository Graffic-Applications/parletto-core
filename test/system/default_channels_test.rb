require "application_system_test_case"

# PCORE-247: an owner marks #design as a default channel in Organization
# settings; someone who signs up through an invite link then has #design in
# their sidebar next to General.
class DefaultChannelsSystemTest < ApplicationSystemTestCase
  setup do
    @owner = User.create!(name: "Default Owner", email: "default-owner@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization = Organization.create!(name: "Acme Defaults")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "owner")
    @general = @organization.channels.find_by(name: "General") || @organization.channels.create!(name: "General")
    @design = @organization.channels.create!(name: "design", created_by: @owner)
    @random = @organization.channels.create!(name: "random", created_by: @owner)
    @owner.ensure_membership_in(@general)
  end

  test "an owner marks #design default and a new member finds it in their sidebar" do
    with_signup("open") do
      log_in_as(@owner)
      visit organization_organization_settings_default_channels_path(@organization)

      assert_text "People already here are not added."
      within("ul[aria-label='Default channels']") do
        assert find_field("#General", disabled: true).checked?
        check "#design"
      end
      assert_text "New members will join #design"
      assert @design.reload.default_for_new_members
      assert_not @design.channel_memberships.exists?(user: @owner)

      link = @organization.join_links.create!(created_by: @owner, expires_at: 7.days.from_now)
      Capybara.reset_session!
      visit "/join/#{link.token}"
      click_link "Sign up to join"
      fill_in "name", with: "Newcomer"
      fill_in "email", with: "default-newcomer@example.com"
      fill_in "password", with: "parletto-demo-42"
      fill_in "password_confirmation", with: "parletto-demo-42"
      click_button "Sign up"

      assert_current_path %r{\A/organizations/#{@organization.id}}
      assert_selector "nav a[href='#{organization_organization_channel_path(@organization, @design)}']"
      assert_selector "nav a[href='#{organization_organization_channel_path(@organization, @general)}']"
      assert_no_selector "nav a[href='#{organization_organization_channel_path(@organization, @random)}']"
    end
  end
end
