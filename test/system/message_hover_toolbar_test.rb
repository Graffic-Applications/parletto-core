require "application_system_test_case"

# A message's desktop hover bar keeps the quick reactions, Add
# reaction and Reply in thread, with a tooltip on each button, and puts the
# rest of the actions behind "More actions".
class MessageHoverToolbarTest < ApplicationSystemTestCase
  BAR = [ "React with 👍", "React with ❤️", "React with 😂", "Add reaction", "Reply in thread", "More actions" ].freeze

  def setup
    @created_objects = []
    @user = create_user("hover-bar-me@example.com", "Hover Bar Me")
    @other = create_user("hover-bar-other@example.com", "Hover Bar Other")
    @organization = create_organization("Hover Bar Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("hover-bar-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    ChannelMembership.find_or_create_by!(user: @other, channel: @channel)
    @theirs = Message.create!(user: @other, channel: @channel, content: "<div>Their <strong>message</strong><br>on two lines</div>")
    @mine = Message.create!(user: @user, channel: @channel, content: "<div>My message</div>")
    log_in_as(@user)
    visit organization_organization_channel_path(@organization, @channel)
    # The desktop pane slides in after a page load; wait before hovering
    assert_selector "main", style: { transform: "none" }
  end

  test "the bar has only the main actions, each with a tooltip" do
    mine = find("#messages [data-message-id='#{@mine.id}']")
    mine.hover

    within(mine) do
      labels = all("[role='toolbar'] button", count: BAR.size).map { |button| button["aria-label"] }
      assert_equal BAR, labels
      find("button[aria-label='Reply in thread']").hover
    end
    assert_selector "[role='tooltip']", text: "Reply in thread"

    within(mine) { find("button[aria-label='More actions']").hover }
    assert_selector "[role='tooltip']", text: "More actions"
    assert_no_selector "[role='tooltip']", text: "Reply in thread"
  end

  test "More holds the rest: edit and delete your own message" do
    mine = find("#messages [data-message-id='#{@mine.id}']")
    choose_message_action(mine, "Edit message")
    assert_selector "trix-editor[aria-label='Edit message']"
    find("trix-editor[aria-label='Edit message']").send_keys(:escape)
    assert_no_selector "trix-editor[aria-label='Edit message']"

    choose_message_action(mine, "Delete message")
    within("[role='dialog']") { click_button "Delete Message" }

    within("#messages") { assert_no_text "My message" }
    assert @mine.reload.deleted_at.present?
  end

  test "More offers no Edit or Delete on someone else's message, and Escape closes it" do
    theirs = find("#messages [data-message-id='#{@theirs.id}']")
    theirs.hover
    within(theirs) { find("button[aria-label='More actions']").click }

    within("[role='menu'][aria-label='More actions']") do
      assert_selector "[role='menuitem']", text: "Copy link"
      assert_selector "[role='menuitem']", text: "Copy text"
      assert_selector "[role='menuitem']", text: "Forward"
      assert_no_selector "[role='menuitem']", text: "Edit message"
      assert_no_selector "[role='menuitem']", text: "Delete message"
    end

    find("[role='menu'][aria-label='More actions'] [role='menuitem']", match: :first).send_keys(:escape)
    assert_no_selector "[role='menu']"
  end

  test "Copy text puts the message's plain text on the clipboard, line breaks kept" do
    cdp("Browser.grantPermissions", permissions: %w[clipboardReadWrite clipboardSanitizedWrite])
    theirs = find("#messages [data-message-id='#{@theirs.id}']")
    choose_message_action(theirs, "Copy text")

    assert_text "Text copied"
    assert_equal "Their message\non two lines", page.evaluate_async_script("navigator.clipboard.readText().then(arguments[0])")
  end

  private

  def cdp(command, **params)
    page.driver.browser.execute_cdp(command, **params)
  end
end
