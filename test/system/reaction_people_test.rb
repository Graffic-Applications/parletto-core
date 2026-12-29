require "application_system_test_case"

# PCORE-719: on a phone, where there is no hover for a reaction's title, a
# long press on a reaction pill lists who reacted while a tap still
# toggles it; a right-click does the same on the desktop. The long-press
# sheet's quick reactions are the person's recent emoji, newest first.
# Real touches go through CDP Input.dispatchTouchEvent on an emulated 390px
# iPhone (as in MessageLongPressSheetTest).
class ReactionPeopleTest < ApplicationSystemTestCase
  IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 " \
              "(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1".freeze
  WIDTH = 390
  WHO_REACTED = "[data-reaction-users]".freeze
  SHEET = "[role='dialog'][aria-modal='true']".freeze

  def setup
    @created_objects = []
    @user = create_user("reaction-people@example.com", "Ada Lovelace")
    @other = create_user("reaction-people-other@example.com", "Bo Builder")
    @organization = create_organization("Reaction People Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("reaction-people-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @message = Message.create!(user: @other, channel: @channel, content: "<div>Ship it today</div>")
    Reaction.create!(message: @message, user: @other, emoji: "🎉")
    Reaction.create!(message: @message, user: @user, emoji: "🎉")
    log_in_as(@user)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    cdp("Emulation.setUserAgentOverride", userAgent: "")
    super
  end

  test "a long press on a pill lists who reacted, and a tap still toggles it" do
    open_channel_on_phone

    long_press(settled_center_of(pill))
    sheet = find("#{WHO_REACTED}[style*='translateY(0']")
    sheet.assert_text "2 people"
    # Rows still below the screen mid-slide read as "" to WebDriver
    wait_for_slide_in(sheet)
    assert_equal [ "Bo Builder", "Ada Lovelace (you)" ], sheet.all("li").map { |li| li.text.sub(/\A[A-Z]\s*/, "") }
    assert_no_selector SHEET, text: "Reply in thread"
    save_screenshot_if_requested("reaction-people-phone")
    # The long press didn't take the reaction back
    within(message_selector) { assert_selector pill, text: "2" }

    tap(sheet.find("button[aria-label='Close']"))
    assert_no_selector WHO_REACTED

    tap(find(pill))
    within(message_selector) { assert_selector pill, text: "1" }
    assert_no_selector WHO_REACTED, wait: 0.5
  end

  test "the long-press sheet's quick reactions are the six most recent emoji, in a row that fits" do
    @user.update_column(:recent_emoji, %w[🚀 🙌 👀 🔥 ✅ 💯 🙏])
    open_channel_on_phone

    long_press(text_of_message)
    sheet = find("#{SHEET}[style*='translateY(0']")
    wait_for_slide_in(sheet)
    quick = sheet.all("button[aria-label^='React with ']").map(&:text)
    assert_equal %w[🚀 🙌 👀 🔥 ✅ 💯], quick
    right_edges = evaluate_script(<<~JS, sheet)
      Array.from(arguments[0].querySelectorAll("button[aria-label^='React with '], button[aria-label='More reactions']"))
        .map((b) => b.getBoundingClientRect().right)
    JS
    assert_equal 7, right_edges.size
    assert right_edges.all? { |right| right <= WIDTH }, "quick reactions overflow: #{right_edges.inspect}"
    save_screenshot_if_requested("reaction-people-quick-row")

    # Reacting with one puts it first everywhere
    tap(sheet.find("button[aria-label='React with 🔥']"))
    within(message_selector) { assert_selector "[data-reaction-pill='🔥']", text: "1" }
    assert_equal "🔥", @user.reload.recent_emoji.first
  end

  # PCORE-843: the tone picked in a picker is the account's, so the quick
  # reactions take it and a reaction is stored in it
  test "a skin tone picked in the phone's picker tones the quick reactions and the reaction, and stays" do
    @user.update_column(:recent_emoji, %w[👋 🚀])
    open_channel_on_phone

    long_press(text_of_message)
    sheet = find("#{SHEET}[style*='translateY(0']")
    wait_for_slide_in(sheet)
    assert_equal %w[👋 🚀 👍 ❤️ 😂], sheet.all("button[aria-label^='React with ']").map(&:text)

    tap(sheet.find("button[aria-label='More reactions']"))
    # The first click opens the tones, the second picks one (taps on the
    # stacked tones miss while they fan out)
    find(".epr-tone-neutral").click
    tone = find(".epr-tone-1f3fd")
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("getComputedStyle(arguments[0]).opacity", tone) == "1"
    end
    wait_for_slide_in(tone)
    tone.click
    assert_selector ".epr-tone-1f3fd[aria-pressed='true']"
    save_screenshot_if_requested("skin-tone-picker-phone")
    Timeout.timeout(Capybara.default_max_wait_time) { sleep 0.05 until @user.reload.skin_tone == "1f3fd" }

    # The picker's own Close, back to the sheet
    tap(find(:xpath, "//h3[text()='Choose emoji']/following-sibling::button[@aria-label='Close']"))
    assert_no_text "Choose emoji"
    sheet = find("#{SHEET}[style*='translateY(0']")
    assert_equal %w[👋🏽 🚀 👍🏽 ❤️ 😂], sheet.all("button[aria-label^='React with ']").map(&:text)
    save_screenshot_if_requested("skin-tone-quick-row-phone")

    tap(sheet.find("button[aria-label='React with 👍🏽']"))
    within(message_selector) { assert_selector "[data-reaction-pill='👍🏽']", text: "1" }
    assert_equal [ "👍🏽" ], @message.reactions.where(user: @user).where.not(emoji: "🎉").pluck(:emoji)

    # A reload starts the picker on the saved tone
    visit current_path
    assert_text "Ship it today"
    long_press(text_of_message)
    sheet = find("#{SHEET}[style*='translateY(0']")
    wait_for_slide_in(sheet)
    tap(sheet.find("button[aria-label='More reactions']"))
    assert_selector ".epr-tone-1f3fd[aria-pressed='true']"
  end

  test "on the desktop the pill keeps its hover title, and a right-click lists who reacted" do
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Ship it today"

    assert_selector "#{pill}[title='Bo Builder, Ada Lovelace']"
    find(pill).right_click
    card = find(WHO_REACTED)
    card.assert_text "Bo Builder"
    card.assert_text "Ada Lovelace (you)"
    within(message_selector) { assert_selector pill, text: "2" }

    page.driver.browser.action.send_keys(:escape).perform
    assert_no_selector WHO_REACTED
  end

  private

  def pill
    "[data-reaction-pill='🎉']"
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end

  def open_channel_on_phone
    cdp("Emulation.setUserAgentOverride", userAgent: IPHONE_UA)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: WIDTH, height: 844, deviceScaleFactor: 3, mobile: true)
    visit organization_organization_channel_path(@organization, @channel)
    assert_text "Ship it today"
  end

  def message_selector
    "article[data-message-id='#{@message.id}']"
  end

  # A point on the message's text, clear of the pills
  def text_of_message
    evaluate_script(<<~JS)
      (() => {
        const prose = document.querySelector("#{message_selector} .prose");
        const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node && node.textContent.trim() === "") node = walker.nextNode();
        const range = document.createRange();
        range.setStart(node, 0);
        range.setEnd(node, 2);
        const rect = range.getBoundingClientRect();
        return [rect.left + rect.width / 2, rect.top + rect.height / 2];
      })()
    JS
  end

  def center_of(selector)
    evaluate_script(<<~JS)
      (() => {
        const rect = document.querySelector("#{selector}").getBoundingClientRect();
        return [rect.left + rect.width / 2, rect.top + rect.height / 2];
      })()
    JS
  end

  # The pill's centre once the page stops moving (the channel's slide-in
  # and scroll to the newest message): pressed any earlier, the finger can
  # land beside it, on the message, which opens the message sheet instead
  def settled_center_of(selector)
    previous = nil
    Timeout.timeout(Capybara.default_max_wait_time) do
      loop do
        point = center_of(selector)
        return point if point == previous

        previous = point
        sleep 0.2
      end
    end
  end

  def touch(type, x, y)
    points = type == "touchEnd" ? [] : [ { x: x, y: y } ]
    cdp("Input.dispatchTouchEvent", type: type, touchPoints: points)
  end

  def long_press((x, y))
    touch("touchStart", x, y)
    sleep 0.7 # past useLongPress's 500ms
    touch("touchEnd", x, y)
  end

  # A finger tap, as a mouse click right after a long press is swallowed
  def tap(element)
    tap_at(*evaluate_script("(() => { const r = arguments[0].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()", element))
  end

  def tap_at(x, y)
    touch("touchStart", x, y)
    touch("touchEnd", x, y)
  end

  # Taps land where the buttons end up once it has slid up
  def wait_for_slide_in(sheet)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until evaluate_script("arguments[0].getAnimations().length", sheet).zero?
    end
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
