require "application_system_test_case"

# PCORE-239: an admin adds :shipit: in Organization Settings → Emoji; a member
# sends it in a message, where it shows as the image, and reacts with it from
# the "Custom" group of the emoji picker.
class CustomEmojiSystemTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("emoji-system-owner@example.com", "Emoji Admin")
    @member = create_user("emoji-system-member@example.com", "Emoji Member")
    @organization = create_organization("Emoji System Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @channel = create_channel("ships")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @member, channel: @channel)
  end

  test "an admin adds :shipit:, a member sends it and reacts with it" do
    log_in_as(@user)
    visit organization_organization_settings_emoji_path(@organization)
    assert_text "Anyone in it can type :name: in a message or react with it."
    attach_file "Image", file_fixture("avatar.png").to_s
    fill_in "Name", with: "shipit"
    click_button "Add emoji"
    within("ul[aria-label='Custom emoji']") { assert_text ":shipit:" }
    assert CustomEmoji.exists?(organization: @organization, name: "shipit")

    Capybara.reset_session!
    log_in_as(@member)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }

    editor = find("trix-editor")
    editor.click
    editor.send_keys("Ready :shipit: go", :enter)

    message = nil
    within("#messages") do
      img = find("article img[data-custom-emoji='shipit']")
      assert_equal ":shipit:", img[:alt]
      assert img[:src].include?("/uploads/organizations/#{@organization.id}/icons/emoji-")
      # The image loaded: members may fetch it
      assert_predicate page.evaluate_script("arguments[0].naturalWidth", img).to_i, :positive?
      message = img.ancestor("[data-message-id]")
    end

    message.hover
    # The quick reactions share its title; the picker button comes last
    within(message) { all("button[title='Add reaction']", minimum: 1).last.click }
    within(".EmojiPickerReact") do
      assert_text "Custom"
      find("button[data-unified='shipit']").click
    end

    within(message) do
      pill = find("button[title='Emoji Member']")
      assert pill.has_css?("img[data-custom-emoji='shipit']")
    end
    sent = @channel.messages.order(:id).last
    assert_equal [ ":shipit:" ], sent.reactions.map(&:emoji)
  end
end
