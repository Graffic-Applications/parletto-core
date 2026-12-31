require "application_system_test_case"

# Ctrl/Cmd+Shift+I opens the channel's details and closes them again, and
# Ctrl/Cmd+. closes the thread or the details, as Slack (PCORE-944).
class PaneShortcutsTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("pane-keys-me@example.com", "Pane Keys Me")
    @other = create_user("pane-keys-other@example.com", "Pane Keys Other")
    @organization = create_organization("Pane Keys Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("pane-keys-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @root = MessageCreationService.create(params: { content: "<div>Who reviews the release?</div>" },
      user: @other, channel: @channel, organization: @organization)
    ThreadReplyService.create(message: Message.new(content: "<div>I can, after lunch</div>"), user: @other,
      channel: @channel, root_message: @root, organization: @organization)
    log_in_as(@user)
  end

  test "Mod+Shift+I toggles the details and Mod+. closes them or the thread" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    composer = find("trix-editor[input='message_content_#{@channel.id}']")
    assert_selector "[data-message-id='#{@root.id}']", text: "Who reviews the release?"
    composer.click

    composer.send_keys([ mod_key, :shift, "i" ])
    assert_selector "[data-testid='channel-details']", text: "pane-keys-room"
    page.active_element.send_keys([ mod_key, :shift, "i" ])
    assert_no_selector "[data-testid='channel-details']"

    composer.click
    composer.send_keys([ mod_key, :shift, "i" ])
    assert_selector "[data-testid='channel-details']"
    page.active_element.send_keys([ mod_key, "." ])
    assert_no_selector "[data-testid='channel-details']"

    find("[data-message-id='#{@root.id}'] button[data-thread-replies]").click
    reply_composer = find("trix-editor[aria-label='Reply in thread']")
    assert_current_path %r{/threads/#{@root.id}}
    reply_composer.click

    reply_composer.send_keys([ mod_key, "." ])
    assert_no_selector "trix-editor[aria-label='Reply in thread']"
    assert_no_current_path %r{/threads/}
    # Nothing left to close: the key does nothing
    page.active_element.send_keys([ mod_key, "." ])
    assert_selector "[data-message-id='#{@root.id}']", text: "Who reviews the release?"
  end

  private

  def mod_key
    page.evaluate_script("/Mac|^iP/.test(navigator.platform)") ? :command : :control
  end
end
