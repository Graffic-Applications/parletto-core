require "application_system_test_case"

# Settings → Appearance → Message display (PCORE-864): Compact drops the
# avatars and puts the name and time on the first line of the text, as in
# Slack; grouped rows sit 2px apart. Clean, the default, keeps the avatars.
class MessageCompactDisplayTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("compact-me@example.com", "Compact Me")
    @other = create_user("compact-other@example.com", "Compact Other")
    @organization = create_organization("Compact Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("compact-room")
    [ @user, @other ].each { |user| user.ensure_membership_in(@channel) }

    # One local day wherever the browser runs (see MessageGroupingTest)
    base = 1.hour.ago.utc.change(min: 10)
    @first = Message.create!(user: @other, channel: @channel, content: "<div>First thought</div>", created_at: base)
    @second = Message.create!(user: @other, channel: @channel, content: "<div>Second thought</div>", created_at: base + 1.minute)
    @user.channel_memberships.find_by!(channel: @channel).update!(last_read_at: Time.current)
  end

  def teardown
    cdp("Emulation.clearDeviceMetricsOverride")
    cdp("Emulation.setTouchEmulationEnabled", enabled: false)
    super
  end

  test "switching to Compact on a computer drops the avatars and puts the name inline" do
    page.current_window.resize_to(1280, 900)
    log_in_as(@user)
    visit_channel
    within(message_element(@first)) { assert_selector "[data-message-avatar]" }

    visit user_settings_appearance_path
    assert_checked_field "Clean"
    assert_text "Avatars, with the name and time above each message."
    choose "Compact"
    assert_checked_field "Compact"
    wait_for_message_display("compact")

    visit_channel
    assert_compact_layout

    # Back to Clean, the avatars return
    visit user_settings_appearance_path
    choose "Clean"
    wait_for_message_display("clean")
    visit_channel
    within(message_element(@first)) { assert_selector "[data-message-avatar]" }
  end

  test "Compact on a phone" do
    @user.update!(message_display: "compact")
    log_in_as(@user)
    cdp("Emulation.setTouchEmulationEnabled", enabled: true, maxTouchPoints: 5)
    cdp("Emulation.setDeviceMetricsOverride", width: 390, height: 844, deviceScaleFactor: 2, mobile: true)
    visit_channel
    assert_compact_layout
  end

  private

  def visit_channel
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_selector "#messages [data-message-id='#{@second.id}']", text: "Second thought"
  end

  def message_element(message)
    find("#messages [data-message-id='#{message.id}']")
  end

  def assert_compact_layout
    assert_no_selector "#messages [data-message-avatar]"
    within(message_element(@first)) { assert_selector "[data-author-name]", text: "Compact Other" }
    within(message_element(@second)) do
      assert_text "Second thought"
      assert_no_selector "[data-author-name]"
      assert_selector "[data-gutter-time]", visible: :all
    end

    layout = page.evaluate_script(<<~JS, @first.id, @second.id)
      ((firstId, secondId) => {
        const row = (id) => document.querySelector(`#messages [data-message-id='${id}']`);
        const header = row(firstId).querySelector("[data-author-name]").closest(".float-left").getBoundingClientRect();
        const prose = row(firstId).querySelector(".message-prose");
        const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node && !node.textContent.trim()) node = walker.nextNode();
        const range = document.createRange();
        range.selectNodeContents(node);
        const text = range.getClientRects()[0];
        return {
          headerTop: header.top, headerBottom: header.bottom, headerRight: header.right,
          textTop: text.top, textBottom: text.bottom, textLeft: text.left,
          gap: row(secondId).getBoundingClientRect().top - row(firstId).getBoundingClientRect().bottom,
          firstPaddingBottom: getComputedStyle(row(firstId)).paddingBottom,
          secondPaddingTop: getComputedStyle(row(secondId)).paddingTop
        };
      })(arguments[0], arguments[1])
    JS

    # The text starts on the header's line, after it
    assert_operator layout["textLeft"], :>=, layout["headerRight"], layout.inspect
    assert_operator layout["textTop"], :>=, layout["headerTop"] - 1, layout.inspect
    assert_operator layout["textBottom"], :<=, layout["headerBottom"] + 1, layout.inspect
    # 2px between the grouped rows
    assert_equal "1px", layout["firstPaddingBottom"]
    assert_equal "1px", layout["secondPaddingTop"]
  end

  def wait_for_message_display(value)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until @user.reload.message_display == value
    end
  end

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
