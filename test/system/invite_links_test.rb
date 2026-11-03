require "application_system_test_case"

# PCORE-231: an owner creates a shareable invite link in Members settings; a
# new person opens it, signs up through it and lands in the organization.
class InviteLinksTest < ApplicationSystemTestCase
  setup do
    @owner = User.create!(name: "Link Owner", email: "link-owner@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42")
    @organization = Organization.create!(name: "Acme Links")
    OrganizationMembership.create!(user: @owner, organization: @organization, role: "owner")
  end

  [ "open", "invite_only" ].each do |mode|
    test "#{mode}: an owner creates a link and a new user signs up through it into the organization" do
      with_signup(mode) do
        log_in_as(@owner)
        visit organization_organization_settings_members_path(@organization)

        assert_text "Invite links"
        select "30 days", from: "Expires after"
        fill_in "Max uses (optional)", with: "5"
        click_button "Create invite link"

        url = find("input[aria-label='New invite link']").value
        assert_match %r{/join/[A-Za-z0-9_-]+\z}, url
        assert_selector "[data-testid=invite-link-row]", text: "0 of 5 uses"

        Capybara.reset_session!
        visit URI(url).path
        assert_text "Join Acme Links"
        click_link "Sign up to join"

        assert_text "You're signing up to join Acme Links."
        fill_in "name", with: "Newcomer"
        fill_in "email", with: "newcomer-#{mode}@example.com"
        fill_in "password", with: "parletto-demo-42"
        fill_in "password_confirmation", with: "parletto-demo-42"
        click_button "Sign up"

        assert_current_path %r{\A/organizations/#{@organization.id}}
        newcomer = User.find_by!(email: "newcomer-#{mode}@example.com")
        assert newcomer.member_of?(@organization)
        assert_equal 1, @organization.join_links.sole.uses_count
      end
    end
  end

  test "a revoked link shows that it is no longer valid" do
    link = @organization.join_links.create!(created_by: @owner)
    token = link.token
    link.revoke!

    visit "/join/#{token}"

    assert_selector "h1", text: "This invite link is no longer valid"
  end
end
