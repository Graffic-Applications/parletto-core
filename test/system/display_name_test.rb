require "application_system_test_case"

# Slack's display name (PCORE-981): set in Settings → About Me, it names the
# member's messages for everyone, and the popover shows it under the full
# name. Cleared, the full name is back.
class DisplayNameTest < ApplicationSystemTestCase
  COMPOSER = "trix-editor[aria-label^='Message']".freeze

  def setup
    @created_objects = []
    @olive = @user = create_user("display-olive@example.com", "Olive Owner")
    @bruno = create_user("display-bruno@example.com", "Bruno Member")
    @organization = create_organization("Display Name Org")
    OrganizationMembership.create!(user: @bruno, organization: @organization, role: "member")
    @channel = create_channel("display-room")
    [ @olive, @bruno ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }
  end

  test "a display name set in settings names the member's messages, and the popover shows both names" do
    log_in_as(@bruno)
    visit user_settings_about_path
    assert_field "Full name", with: "Bruno Member"
    fill_in "Display name", with: " Ana "
    click_button "Save Changes"
    assert_text "Profile updated successfully"
    assert_equal "Ana", @bruno.reload.display_name
    assert_equal "Bruno Member", @bruno.name

    visit organization_organization_channel_path(@organization, @channel)
    composer = find("#{COMPOSER}:focus")
    composer.send_keys("Hello as Ana")
    composer.send_keys(:enter)
    row = find("[data-message-id]", text: "Hello as Ana")
    assert_equal "Ana", row.find("[data-author-name]").text
    assert_match(/\AAna, /, row[:"aria-label"])

    using_session(:olive) do
      log_in_as(@olive)
      visit organization_organization_channel_path(@organization, @channel)
      author = find("[data-message-id='#{Message.last.id}'] [data-author-name]", exact_text: "Ana")
      assert_no_text "Bruno Member"

      author.click
      assert_selector "[role=dialog]", text: "Bruno Member"
      assert_selector "[data-testid='user-popover-display-name']", exact_text: "Display name: Ana"
    end
  end
end
