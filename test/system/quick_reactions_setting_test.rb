require "application_system_test_case"

# Settings → Appearance → Quick reactions (PCORE-866), as Slack's "One-click
# reactions: Show my custom set": the emoji chosen there come first on the
# desktop hover bar, and reacting doesn't move them. The phone's long-press
# sheet is in MessageLongPressSheetTest.
class QuickReactionsSettingTest < ApplicationSystemTestCase
  def setup
    @created_objects = []
    @user = create_user("quick-reactions-me@example.com", "Quick Reactions Me")
    @other = create_user("quick-reactions-other@example.com", "Quick Reactions Other")
    @organization = create_organization("Quick Reactions Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("quick-reactions-room")
    [ @user, @other ].each { |user| user.ensure_membership_in(@channel) }
    @theirs = Message.create!(user: @other, channel: @channel, content: "<div>Pick a reaction</div>")
    page.current_window.resize_to(1280, 900)
    log_in_as(@user)
  end

  test "choosing 👀 and 🎉 puts them first on the hover bar, and reacting doesn't move them" do
    # The page's first read of the user, still Most recent, would put the
    # radio back after the choice (PCORE-978)
    await_user_loaded { visit user_settings_appearance_path }
    assert_checked_field "Most recent"
    assert_no_selector "[data-quick-reaction-slot]"

    choose "My own"
    assert_checked_field "My own"
    # Starts from the row shown now: the fixed three, then empty slots
    wait_for_quick_reactions(%w[👍 ❤️ 😂])
    assert_selector "[data-quick-reaction-slot]", count: 6

    pick_for_slot(1, "eyes", "1f440")
    wait_for_quick_reactions(%w[👀 ❤️ 😂])
    pick_for_slot(2, "tada", "1f389")
    wait_for_quick_reactions(%w[👀 🎉 😂])
    assert_selector "[data-quick-reaction-slot='2']", text: "🎉"
    save_screenshot_if_requested("quick-reactions-settings")

    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_equal [ "React with 👀", "React with 🎉", "React with 😂" ], bar_reactions
    save_screenshot_if_requested("quick-reactions-hover-bar")

    # A reaction from the picker goes into the recent emoji, not the bar
    message = find("#messages [data-message-id='#{@theirs.id}']")
    message.hover
    within(message) { find("button[aria-label='Add reaction']").click }
    within(".EmojiPickerReact") do
      find(".epr-search-container input").set("rocket")
      find("button[data-unified='1f680']", match: :first).click
    end
    within(message) { assert_selector "button[title='Quick Reactions Me']", text: "1" }
    Timeout.timeout(Capybara.default_max_wait_time) { sleep 0.05 until @user.reload.recent_emoji.first == "🚀" }
    assert_equal [ "React with 👀", "React with 🎉", "React with 😂" ], bar_reactions

    # Most recent again: the rocket, reacted with, leads
    await_user_loaded { visit user_settings_appearance_path }
    choose "Most recent"
    wait_for_quick_reactions(nil)
    visit organization_organization_channel_path(@organization, @channel)
    assert_selector "main", style: { transform: "none" }
    assert_equal "React with 🚀", bar_reactions.first
  end

  private

  def pick_for_slot(slot, search, unified)
    find("[data-quick-reaction-slot='#{slot}']").click
    within(".EmojiPickerReact") do
      find(".epr-search-container input").set(search)
      find("button[data-unified='#{unified}']", match: :first).click
    end
    assert_no_selector ".EmojiPickerReact"
  end

  def wait_for_quick_reactions(expected)
    Timeout.timeout(Capybara.default_max_wait_time) do
      sleep 0.05 until @user.reload.quick_reactions == expected
    end
  end

  def bar_reactions
    # The channel's first page of messages took over 5 s at load 100
    message = find("#messages [data-message-id='#{@theirs.id}']", wait: 15)
    message.hover
    within(message) do
      # The quick reactions are the bar's buttons before Add reaction
      labels = all("[role='toolbar'] button[aria-pressed]", count: 3).map { |button| button["aria-label"] }
      labels.map { |label| label.sub(/\ARemove (.+) reaction\z/, 'React with \\1') }
    end
  end

  def save_screenshot_if_requested(name)
    return unless (dir = ENV["SCREENSHOT_DIR"])

    FileUtils.mkdir_p(dir)
    page.save_screenshot(File.join(dir, "#{name}.png"))
  end
end
