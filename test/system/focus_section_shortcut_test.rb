require "application_system_test_case"

# F6 moves focus to the next section, Shift+F6 to the previous one: the
# sidebar, the messages, the composer and the open thread, as Slack
# (PCORE-959).
class FocusSectionShortcutTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("f6-me@example.com", "F6 Me")
    @other = create_user("f6-other@example.com", "F6 Other")
    @organization = create_organization("F6 Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("f6-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @root = MessageCreationService.create(params: { content: "<div>Who reviews the release?</div>" },
      user: @other, channel: @channel, organization: @organization)
    ThreadReplyService.create(message: Message.new(content: "<div>I can, after lunch</div>"), user: @other,
      channel: @channel, root_message: @root, organization: @organization)
    @last = MessageCreationService.create(params: { content: "<div>Ship it today</div>" },
      user: @other, channel: @channel, organization: @organization)
    log_in_as(@user)
  end

  test "F6 cycles sidebar, messages, composer and thread; Shift+F6 goes back" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    composer = find("trix-editor[input='message_content_#{@channel.id}']")
    assert_selector "[data-message-id='#{@last.id}']", text: "Ship it today"

    find("[data-message-id='#{@root.id}'] button[data-thread-replies]").click
    reply_composer = find("trix-editor[aria-label='Reply in thread']")
    assert_current_path %r{/threads/#{@root.id}\z}
    composer.click
    assert_equal composer, page.active_element

    page.active_element.send_keys(:f6)
    assert_equal reply_composer, page.active_element

    page.active_element.send_keys(:f6)
    assert_equal "page", page.active_element["aria-current"]
    assert_match %r{/channels/#{@channel.id}\z}, page.active_element["href"]
    assert_equal "Channels and direct messages",
      page.evaluate_script("document.activeElement.closest('nav')?.getAttribute('aria-label')")

    page.active_element.send_keys(:f6)
    assert_equal @last.id.to_s, page.active_element["data-message-id"]
    assert page.evaluate_script("!!document.activeElement.closest('#messages')")

    page.active_element.send_keys(:f6)
    assert_equal composer, page.active_element

    page.active_element.send_keys([ :shift, :f6 ])
    assert_equal @last.id.to_s, page.active_element["data-message-id"]
  end
end
