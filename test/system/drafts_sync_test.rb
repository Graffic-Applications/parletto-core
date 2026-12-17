require "application_system_test_case"

# PCORE-667: a draft follows the user to their other devices. Typed on one
# (the desktop), it is in the composer on the other (the phone); sending it
# there clears it on the desktop, and typing there shows up live.
class DraftsSyncSystemTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @user = create_user("drafts-sync@example.com", "Drafts Sync")
    @organization = create_organization("Drafts Sync Org")
    @channel = create_channel("drafts-sync-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
  end

  test "a draft typed on one device is in the composer on another, and sending it there clears it" do
    open_channel
    composer = find(COMPOSER)
    composer.click
    composer.send_keys("Pick up milk")
    wait_for_draft("Pick up milk")

    using_session(:phone) do
      open_channel(subscribed: false)
      assert_selector COMPOSER, text: "Pick up milk"
      find(COMPOSER).click
      page.send_keys(:enter)
      assert_selector "#messages", text: "Pick up milk"
    end

    # The desktop's composer held just the saved draft: it empties
    assert_selector COMPOSER, exact_text: ""
    assert_nil Draft.find_by(user: @user, channel: @channel)

    using_session(:phone) do
      find(COMPOSER).send_keys("From the phone")
    end

    # Pushed into the desktop's empty composer as it is typed
    assert_selector COMPOSER, text: "From the phone"
  end

  private

  # Only the first session waits to be subscribed: await_cable_subscription
  # sets its counter up in one browser per test, and the phone only sends
  def open_channel(subscribed: true)
    log_in_as(@user)
    path = organization_organization_channel_path(@organization, @channel)
    subscribed ? await_cable_subscription { visit path } : visit(path)
    # The desktop pane slides in after a page load; wait before clicking
    assert_selector "main", style: { transform: "none" }
  end

  def wait_for_draft(text)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.1 until Draft.find_by(user: @user, channel: @channel)&.body&.include?(text)
    end
  end
end
