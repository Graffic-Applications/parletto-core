require "application_system_test_case"

# One person with two windows of the same browser, each in another
# organization. They share the session cookie, and opening an organization
# switches it, so the first window's requests went to the second window's
# organization: its channel 404ed over and over (~120 on the owner's Pixel,
# PCORE-610). Each window now sends its own organization. A channel link
# from the other organization goes there once.
class TwoWindowsTwoOrganizationsTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @user = create_user("two-windows@example.com", "Two Windows")
    @org_a = create_organization("Windows Org A")
    @org_b = create_organization("Windows Org B")
    @channel_a = Channel.create!(name: "alpha-room", organization: @org_a, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel_a)
    @channel_b = Channel.create!(name: "beta-room", organization: @org_b, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel_b)
  end

  test "two windows stay in their own organizations with no 404s" do
    log_in_as @user
    visit organization_organization_channel_path(@org_a, @channel_a)
    assert_selector COMPOSER
    window_a = current_window

    # The second window opens org B, which moves the shared session to B
    window_b = open_new_window
    within_window(window_b) do
      visit organization_organization_channel_path(@org_b, @channel_b)
      assert_selector COMPOSER
      send_message "Hello from B"
    end
    assert_equal @org_b.id, @user.reload.last_organization_id

    # The first window keeps working in org A: sending, and the sidebar
    within_window(window_a) do
      send_message "Hello from A"
      click_link "General"
      assert_current_path organization_organization_channel_path(@org_a, @org_a.channels.find_by!(name: "General"))
      assert_selector COMPOSER
      assert_no_text "Channel not found"
    end
    assert @channel_a.messages.exists?(plain_text: "Hello from A")
    assert @channel_b.messages.exists?(plain_text: "Hello from B")

    # A link to org A's channel opened in the org B window goes to org A once
    within_window(window_b) do
      visit organization_organization_channel_path(@org_b, @channel_a)
      assert_current_path organization_organization_channel_path(@org_a, @channel_a)
      assert_selector "[data-message-id]", text: "Hello from A"
      assert_no_text "Channel not found"
    end

    assert_empty browser_console_errors.grep(/404/), "no request should 404"
  ensure
    window_b&.close
  end

  private

  def send_message(text)
    find(COMPOSER).send_keys(text, :enter)
    assert_selector "[data-message-id]", text: text
  end
end
