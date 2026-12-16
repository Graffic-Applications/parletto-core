require "application_system_test_case"

# Buttons a bot posts under its message (PCORE-661): a member clicks one in
# their own browser, and everyone with the channel open sees "Bo chose
# Approve" under the buttons without a reload. The bot hears the click in its
# event feed, and can take the buttons away.
class BotMessageButtonsTest < ApplicationSystemTestCase
  BUTTONS = [
    { id: "approve", label: "Approve", style: "primary" },
    { id: "reject", label: "Reject", style: "danger" }
  ].freeze

  def setup
    @created_objects = []
    @user = create_user("buttons-reader@example.com", "Ada Reader")
    @organization = create_organization("Buttons Live Org")
    @other = create_user("buttons-clicker@example.com", "Bo Clicker")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("buttons-live-room")
    [ @user, @other ].each { |user| ChannelMembership.find_or_create_by!(user: user, channel: @channel) }

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Deploybot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
    @message = MessageCreationService.create(params: { content: "<div>Deploy v2 to production?</div>", buttons: BUTTONS },
      user: @bot.user, channel: @channel, organization: @organization)
    ChannelMembership.where(channel: @channel).update_all(unread_count: 0, last_read_at: Time.current)
  end

  def message_selector
    "#messages [data-message-id='#{@message.id}']"
  end

  # await_cable_subscription watches the default session only
  def open_channel(await_cable: true)
    path = organization_organization_channel_path(@organization, @channel)
    await_cable ? await_cable_subscription { visit path } : visit(path)
    assert_selector "main", style: { transform: "none" }
    assert_selector message_selector, text: "Deploy v2 to production?"
  end

  test "a click in another browser shows live as who chose what, and the bot hears it" do
    log_in_as(@user)
    open_channel
    within(message_selector) do
      assert_selector "button[data-button-id='approve']", text: "Approve"
      assert_selector "button[data-button-id='reject']", text: "Reject"
    end

    using_session(:other) do
      log_in_as(@other)
      open_channel(await_cable: false)
      find("#{message_selector} button[data-button-id='approve']").click
      within(message_selector) do
        assert_text "You chose Approve"
        assert_selector "button[data-button-id='approve'][aria-pressed='true']"
      end
    end

    within(message_selector) { assert_text "Bo Clicker chose Approve" }
    assert_equal [ [ @other.id, "approve" ] ], ButtonClick.where(message: @message).pluck(:user_id, :button_id)

    find("#{message_selector} button[data-button-id='reject']").click
    within(message_selector) do
      assert_text "You chose Reject"
      assert_text "Bo Clicker chose Approve"
    end
    using_session(:other) do
      within(message_selector) { assert_text "Ada Reader chose Reject" }
    end

    # The bot is done: its buttons go for everyone
    @message.update!(buttons: nil)
    ButtonClick.broadcast_update(@message)
    within(message_selector) do
      assert_no_selector "button[data-button-id='approve']"
      assert_no_text "chose"
    end
  end

  test "the buttons work under a bot's reply in a thread" do
    reply = ThreadReplyService.create(
      message: Message.new(content: "<div>Roll back?</div>", buttons: [ { id: "yes", label: "Roll back", style: "danger" } ]),
      user: @bot.user, channel: @channel, root_message: @message, organization: @organization
    ).message
    log_in_as(@user)
    open_channel
    within(message_selector) { click_on "1 reply" }

    find("[data-message-id='#{reply.id}'] button[data-button-id='yes']", text: "Roll back").click
    assert_selector "[data-message-id='#{reply.id}']", text: "You chose Roll back"
    assert_equal "yes", ButtonClick.find_by!(message: reply, user: @user).button_id
  end
end
