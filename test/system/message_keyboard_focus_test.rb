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

  # Single keys on the focused message, as Slack (PCORE-948)
  test "E edits, P pins, M marks unread and T opens the thread of the focused message" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    composer = find("trix-editor[input='message_content_#{@channel.id}']")
    assert_selector "[data-message-id='#{@last.id}']", text: "Ship it today"
    composer.click

    # E on someone else's message does nothing; on your own it edits, and
    # focus comes back to the message when the edit is cancelled
    composer.send_keys([ :shift, :tab ])
    assert_focused_message @last
    page.active_element.send_keys("e")
    assert_no_selector "[role='dialog']"
    assert_focused_message @last
    page.active_element.send_keys(:up)
    assert_focused_message @middle
    page.active_element.send_keys("e")
    within("[role='dialog']", text: "Edit Message") do
      assert_selector "trix-editor", text: "The build is green"
      click_button "Cancel"
    end
    assert_no_selector "[role='dialog']"
    assert_focused_message @middle

    # P pins it, and P again unpins it
    page.active_element.send_keys(:down)
    assert_focused_message @last
    page.active_element.send_keys("p")
    assert_selector "[data-message-id='#{@last.id}'][data-pinned]"
    assert_until { Pin.exists?(message: @last) }
    assert_focused_message @last
    page.active_element.send_keys("p")
    assert_no_selector "[data-message-id='#{@last.id}'][data-pinned]"
    assert_until { !Pin.exists?(message: @last) }

    # M marks the channel unread from the root
    page.active_element.send_keys(:home)
    assert_focused_message @root
    page.active_element.send_keys("m")
    assert_selector "#messages [role='separator'][aria-label='New messages'] + [data-message-id='#{@root.id}']"

    # T opens its thread
    find("#messages [data-message-id='#{@root.id}']").evaluate_script("this.focus()")
    assert_focused_message @root
    page.active_element.send_keys("t")
    assert_selector "trix-editor[aria-label='Reply in thread']"
    assert_current_path %r{/threads/#{@root.id}\z}
  end

  # Slack's S, share message (PCORE-962)
  test "S forwards the focused message, Esc gives focus back, and s in the composer is text" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    composer = find("trix-editor[input='message_content_#{@channel.id}']")
    assert_selector "[data-message-id='#{@last.id}']", text: "Ship it today"
    composer.click

    composer.send_keys([ :shift, :tab ])
    assert_focused_message @last
    page.active_element.send_keys("s")
    assert_selector "[role='dialog']", text: "Forward message"
    page.active_element.send_keys(:escape)
    assert_no_selector "[role='dialog']"
    assert_focused_message @last

    # Typed in the composer, s is a letter
    page.active_element.send_keys(:escape)
    assert_equal composer, page.active_element
    composer.send_keys("ss")
    assert_selector "trix-editor[input='message_content_#{@channel.id}']", text: "ss"
    assert_no_selector "[role='dialog']"
  end

  # Slack's current letters for forward and mark unread, and its code block
  # key in the composer (PCORE-970)
  test "F forwards, U marks unread, and Mod+Alt+Shift+C makes a code block" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    composer = find("trix-editor[input='message_content_#{@channel.id}']")
    assert_selector "[data-message-id='#{@last.id}']", text: "Ship it today"
    composer.click

    composer.send_keys([ :shift, :tab ])
    assert_focused_message @last
    page.active_element.send_keys("f")
    assert_selector "[role='dialog']", text: "Forward message"
    # The dialog is open: U doesn't reach the message under it
    page.active_element.send_keys("u")
    assert_no_selector "#messages [role='separator'][aria-label='New messages']"
    page.active_element.send_keys(:escape)
    assert_no_selector "[role='dialog']"
    assert_focused_message @last

    page.active_element.send_keys(:home)
    assert_focused_message @root
    page.active_element.send_keys("u")
    assert_selector "#messages [role='separator'][aria-label='New messages'] + [data-message-id='#{@root.id}']"

    # In the composer f and u are letters, and the chord starts a code block
    composer.click
    composer.send_keys("fu")
    assert_selector "trix-editor[input='message_content_#{@channel.id}']", text: "fu"
    assert_no_selector "[role='dialog']"
    composer.send_keys([ mod_key, :alt, :shift, "c" ])
    assert_selector "trix-editor[input='message_content_#{@channel.id}'] pre", text: "fu"
    composer.send_keys([ mod_key, :alt, :shift, "c" ])
    assert_no_selector "trix-editor[input='message_content_#{@channel.id}'] pre"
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

  def assert_until(timeout: 5)
    deadline = Time.current + timeout
    until yield
      flunk "condition never became true" if Time.current > deadline
      sleep 0.1
    end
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
