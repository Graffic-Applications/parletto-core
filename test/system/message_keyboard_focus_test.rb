require "application_system_test_case"

# Shift+Tab in the composer focuses the newest message, ↑/↓ move between
# messages and Esc goes back to the composer, as Slack (PCORE-947). The
# focused row shows its hover actions.
class MessageKeyboardFocusTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("keyfocus-me@example.com", "Keyfocus Me")
    @other = create_user("keyfocus-other@example.com", "Keyfocus Other")
    @organization = create_organization("Keyfocus Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("keyfocus-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @root = post("Who reviews the release?")
    @first_reply = reply("I can, after lunch")
    @last_reply = reply("Or tomorrow morning")
    @middle = post("The build is green", user: @user)
    @last = post("Ship it today")
    log_in_as(@user)
  end

  test "Shift+Tab, ↑↑, ↓ and Esc in a channel and in a thread" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    composer = find("trix-editor[input='message_content_#{@channel.id}']")
    assert_selector "[data-message-id='#{@last.id}']", text: "Ship it today"
    composer.click

    composer.send_keys([ :shift, :tab ])
    assert_focused_message @last
    assert_actions_bar_shown @last

    page.active_element.send_keys(:up)
    assert_focused_message @middle
    page.active_element.send_keys(:up)
    assert_focused_message @root
    page.active_element.send_keys(:down)
    assert_focused_message @middle
    # Only the focused row is a Tab stop
    assert_equal [ @middle.id.to_s ],
      all("#messages article[tabindex]", visible: :all).map { |row| row["data-message-id"] }

    page.active_element.send_keys(:escape)
    assert_equal composer, page.active_element

    find("[data-message-id='#{@root.id}'] button[data-thread-replies]").click
    reply_composer = find("trix-editor[aria-label='Reply in thread']")
    assert_selector "[data-thread-panel] [data-message-id='#{@last_reply.id}']", text: "Or tomorrow morning"
    # The panel has finished opening before the keys
    assert_current_path %r{/threads/#{@root.id}\z}
    reply_composer.click

    reply_composer.send_keys([ :shift, :tab ])
    assert_focused_message @last_reply
    page.active_element.send_keys(:up)
    assert_focused_message @first_reply
    page.active_element.send_keys(:up)
    assert_focused_message @root
    page.active_element.send_keys(:down)
    assert_focused_message @first_reply

    page.active_element.send_keys(:escape)
    assert_equal reply_composer, page.active_element
    # Esc went back to the reply composer and left the thread open
    assert_selector "trix-editor[aria-label='Reply in thread']"

    # Mod+. (PCORE-944) still closes the thread from a focused reply
    reply_composer.send_keys([ :shift, :tab ])
    assert_focused_message @last_reply
    page.active_element.send_keys([ mod_key, "." ])
    assert_no_selector "trix-editor[aria-label='Reply in thread']"
  end

  private

  def post(text, user: @other)
    MessageCreationService.create(params: { content: "<div>#{text}</div>" },
      user: user, channel: @channel, organization: @organization)
  end

  def reply(text)
    message = Message.new(content: "<div>#{text}</div>")
    ThreadReplyService.create(message: message, user: @other, channel: @channel, root_message: @root,
      organization: @organization)
    message
  end

  def mod_key
    page.evaluate_script("/Mac|^iP/.test(navigator.platform)") ? :command : :control
  end

  def assert_focused_message(message)
    page.document.synchronize do
      raise Capybara::ElementNotFound, "message #{message.id} not focused" unless
        page.active_element["data-message-id"] == message.id.to_s
    end
  end

  def assert_actions_bar_shown(message)
    page.document.synchronize do
      opacity = evaluate_script(<<~JS)
        getComputedStyle(document.querySelector(
          "#messages [data-message-id='#{message.id}'] [role=toolbar]").parentElement).opacity
      JS
      raise Capybara::ElementNotFound, "actions bar hidden (#{opacity})" unless opacity == "1"
    end
  end
end
