require "application_system_test_case"

# PCORE-210: a composer draft restored after a reload leaves the caret after
# its text, so typing appends to the draft.
class DraftRestoreTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @user = create_user("draft-restore@example.com", "Draft Restore")
    @organization = create_organization("Draft Restore Org")
    @channel = create_channel("draft-restore-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    log_in_as(@user)
  end

  test "typing after a restored draft appends to it" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    composer = find(COMPOSER)
    composer.click
    composer.send_keys("Unsent draft")
    # The draft is saved a second after the last keystroke
    assert_draft_saved

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector COMPOSER, text: "Unsent draft"
    # Focus without clicking, so the click doesn't place the caret itself
    page.execute_script("document.querySelector(arguments[0]).focus()", COMPOSER)
    assert_selector "#{COMPOSER}:focus"
    page.send_keys(" and more")

    assert_selector COMPOSER, text: "Unsent draft and more"
  end

  private

  def assert_draft_saved
    page.document.synchronize do
      saved = page.evaluate_script(<<~JS)
        Object.keys(localStorage).some((key) =>
          key.startsWith("draft:") && localStorage.getItem(key).includes("Unsent draft"))
      JS
      raise Capybara::ExpectationNotMet, "the draft was not saved" unless saved
    end
  end
end
