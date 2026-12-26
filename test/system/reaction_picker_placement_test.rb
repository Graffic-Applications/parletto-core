require "application_system_test_case"

# The emoji picker from a message's "Add reaction" opens above the message
# when there is no room below it: for the last message in a channel or a
# thread it stays on screen and over the composer, never under it
# (PCORE-782).
class ReactionPickerPlacementTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze

  def setup
    @created_objects = []
    @user = create_user("reaction-picker-me@example.com", "Reaction Picker Me")
    @other = create_user("reaction-picker-other@example.com", "Reaction Picker Other")
    @organization = create_organization("Reaction Picker Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("reaction-picker-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    # Enough of each that the last one is right above its composer
    40.times { |i| Message.create!(user: @user, channel: @channel, content: "<div>Filler #{i}</div>") }
    @root = MessageCreationService.create(params: { content: "<div>Who reviews the release?</div>" },
      user: @other, channel: @channel, organization: @organization)
    @last = @root
    20.times { |i| reply("Thread filler #{i}", user: i.even? ? @user : @other) }
    @reply = reply("I can, after lunch", user: @other)
    log_in_as(@user)
  end

  # The phone tests' emulation outlives them in the shared browser
  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "the picker for the last message in a channel sits over the composer, fully on screen" do
    open_channel
    open_reaction_picker(find("#messages [data-message-id='#{@last.id}']"))
    assert_picker_fully_visible

    within(".EmojiPickerReact") { find("button[data-unified='1f600']", match: :first).click }
    assert_no_selector ".EmojiPickerReact"
    assert_equal [ "😀" ], @last.reload.reactions.map(&:emoji)
  end

  test "the picker for the last reply in a thread sits over the thread composer, fully on screen" do
    open_channel
    find("[data-message-id='#{@root.id}'] button[data-thread-replies]").click
    reply = find("[data-message-id='#{@reply.id}']", text: "I can, after lunch")
    open_reaction_picker(reply)
    assert_picker_fully_visible
  end

  test "the composer's picker is fully on screen in the channel and the thread on desktop" do
    open_channel
    open_composer_picker(channel_composer)
    assert_picker_fully_visible
    find("[role='dialog'][aria-label='Emoji'] input").send_keys(:escape)
    assert_no_selector ".EmojiPickerReact"

    find("[data-message-id='#{@root.id}'] button[data-thread-replies]").click
    assert_selector "[data-message-id='#{@reply.id}']"
    open_composer_picker(thread_composer)
    assert_picker_fully_visible
  end

  test "the composer's picker is fully on screen in the channel and the thread on a phone" do
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 3, mobile: true)
    open_channel

    open_phone_composer_picker(channel_composer)
    assert_picker_fully_visible
    find("[role='dialog'][aria-label='Emoji'] input").send_keys(:escape)
    assert_no_selector ".EmojiPickerReact"

    find("[data-message-id='#{@root.id}'] button[data-thread-replies]").click
    assert_selector "[data-message-id='#{@reply.id}']"
    assert_selector "main", style: { transform: "none" }
    open_phone_composer_picker(thread_composer)
    assert_picker_fully_visible
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_channel
    visit organization_organization_channel_path(@organization, @channel)
    # The pane slides in after a page load; wait before hovering
    assert_selector "main", style: { transform: "none" }
    # The list has settled at the bottom, with the thread's reply row
    assert_selector "[data-message-id='#{@root.id}'] button[data-thread-replies]", text: "21 replies"
  end

  def channel_composer
    find("trix-editor[input='message_content_#{@channel.id}']").ancestor("form")
  end

  def thread_composer
    find("trix-editor[aria-label='Reply in thread']").ancestor("form")
  end

  def open_composer_picker(form)
    within(form) { find("trix-toolbar button[aria-label='Emoji']").click }
    assert_selector ".EmojiPickerReact"
  end

  # On a phone the emoji button is in the Aa menu of the visible composer
  def open_phone_composer_picker(form)
    within(form) { find("button[aria-label='Text formatting']").click }
    within(".trix-format-menu") { find("button[aria-label='Emoji']").click }
    assert_selector ".EmojiPickerReact"
  end

  def reply(text, user:)
    message = Message.new(content: "<div>#{text}</div>")
    ThreadReplyService.create(message: message, user: user, channel: @channel, root_message: @root,
      organization: @organization)
    message
  end

  def open_reaction_picker(message)
    wait_until_still(message)
    # A late scroll to the bottom can move the message from under the pointer
    3.times do
      message.hover
      break if message.has_css?("button[aria-label='Add reaction']", wait: 1)
    end
    within(message) { find("button[aria-label='Add reaction']").click }
    assert_selector ".EmojiPickerReact"
  end

  # Inside the viewport, and what is on screen at its corners and centre is
  # the picker, not a composer drawn over it
  def assert_picker_fully_visible
    result = page.evaluate_script(<<~JS)
      (() => {
        const picker = document.querySelector(".EmojiPickerReact");
        const rect = picker.getBoundingClientRect();
        const { innerWidth, innerHeight } = window;
        const inset = 6;
        const points = [
          [rect.left + inset, rect.top + inset],
          [rect.right - inset, rect.top + inset],
          [rect.left + inset, rect.bottom - inset],
          [rect.right - inset, rect.bottom - inset],
          [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2],
        ];
        return {
          inViewport: rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth,
          covered: points.filter(([x, y]) => !picker.contains(document.elementFromPoint(x, y)))
            .map(([x, y]) => [Math.round(x), Math.round(y), document.elementFromPoint(x, y)?.outerHTML?.slice(0, 80)]),
        };
      })()
    JS
    assert result["inViewport"], "the picker runs off the screen"
    assert_empty result["covered"], "something covers the picker"
  end
end
