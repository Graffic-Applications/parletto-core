require "application_system_test_case"

# Ctrl/Cmd+Shift+\ in the composer opens the reaction picker on the newest
# message, or on the newest reply from a thread's composer, as Slack
# (PCORE-939). Picking an emoji or Escape puts focus back in the composer.
class ReactToLatestShortcutTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("react-latest-me@example.com", "React Latest Me")
    @other = create_user("react-latest-other@example.com", "React Latest Other")
    @organization = create_organization("React Latest Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("react-latest-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @root = MessageCreationService.create(params: { content: "<div>Who reviews the release?</div>" },
      user: @other, channel: @channel, organization: @organization)
    @reply = Message.new(content: "<div>I can, after lunch</div>")
    ThreadReplyService.create(message: @reply, user: @other, channel: @channel, root_message: @root,
      organization: @organization)
    @last = MessageCreationService.create(params: { content: "<div>Ship it today</div>" },
      user: @other, channel: @channel, organization: @organization)
    log_in_as(@user)
  end

  test "the shortcut reacts to the last message, and the thread's last reply from its composer" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    composer = find("trix-editor[input='message_content_#{@channel.id}']")
    assert_selector "[data-message-id='#{@last.id}']", text: "Ship it today"
    composer.click

    composer.send_keys([ :control, :shift, "\\" ])
    pick_thumbs_up

    assert_no_selector ".EmojiPickerReact"
    within("[data-message-id='#{@last.id}']") { assert_selector "button", text: "👍" }
    assert_equal [ "👍" ], @last.reload.reactions.map(&:emoji)
    assert_empty @root.reload.reactions
    assert_equal composer, page.active_element

    find("[data-message-id='#{@root.id}'] button[data-thread-replies]").click
    reply_composer = find("trix-editor[aria-label='Reply in thread']")
    assert_selector "[data-message-id='#{@reply.id}']", text: "I can, after lunch"
    reply_composer.click

    reply_composer.send_keys([ :control, :shift, "\\" ])
    assert_selector ".EmojiPickerReact"
    page.active_element.send_keys(:escape)

    assert_no_selector ".EmojiPickerReact"
    assert_equal reply_composer, page.active_element
    # Escape closed the picker only, not the thread
    assert_selector "trix-editor[aria-label='Reply in thread']"

    reply_composer.send_keys([ :control, :shift, "\\" ])
    pick_thumbs_up
    assert_no_selector ".EmojiPickerReact"
    assert_equal [ "👍" ], @reply.reload.reactions.map(&:emoji)
  end

  private

  # The search has the focus; 👍 is far down the list, which only renders
  # what is in view
  def pick_thumbs_up
    within(".EmojiPickerReact") do
      assert_equal find("input"), page.active_element
      page.active_element.send_keys("thumbs up")
      find("button[data-unified='1f44d']", match: :first).click
    end
  end
end
