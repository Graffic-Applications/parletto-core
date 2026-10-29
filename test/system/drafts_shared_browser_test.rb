require "application_system_test_case"

# PCORE-236: drafts are kept per user, so the next person on a shared browser
# never sees the previous one's draft, and Logout removes the user's drafts
# from the browser.
class DraftsSharedBrowserSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @ada = @user = create_user("drafts-shared-ada@example.com", "Ada Shared")
    @organization = create_organization("Drafts Shared Org")
    @bea = create_user("drafts-shared-bea@example.com", "Bea Shared")
    OrganizationMembership.create!(user: @bea, organization: @organization, role: "member")
    @channel = create_channel("drafts-shared-room")
    [ @ada, @bea ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
  end

  test "Logout removes the user's drafts, and the next user sees none" do
    leave_draft_as(@ada)

    visit user_settings_path
    click_button "Logout"
    assert_current_path login_path
    assert_empty draft_keys

    assert_sees_no_draft_as(@bea)
  end

  test "without a Logout the next user still doesn't see the draft" do
    leave_draft_as(@ada)
    # The session ends without Logout (e.g. it expired): the cookie goes,
    # the draft stays
    page.driver.browser.manage.delete_all_cookies
    visit login_path
    assert_equal 1, draft_keys.size

    assert_sees_no_draft_as(@bea)
  end

  private

  def leave_draft_as(user)
    log_in_as(user)
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
    composer = find(COMPOSER)
    composer.click
    composer.send_keys("Ada's private thought")
    # Shows once the draft is saved
    within(sidebar_row) { assert_selector "[data-testid='draft-marker']" }
  end

  def assert_sees_no_draft_as(user)
    log_in_as(user)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector COMPOSER
    within(sidebar_row) { assert_no_selector "[data-testid='draft-marker']" }
    assert_no_selector COMPOSER, text: "Ada's private thought"

    visit organization_organization_drafts_path(@organization)
    assert_text "No drafts. Anything you type and don't send shows up here."
  end

  def draft_keys
    page.evaluate_script("Object.keys(localStorage).filter((key) => key.startsWith('draft:'))")
  end

  def sidebar_row
    find("nav a[href='#{organization_organization_channel_path(@organization, @channel)}']")
  end
end
