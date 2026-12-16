require "test_helper"

# A bot posts a message with up to 5 buttons (POST
# /api/v1/channels/:id/messages with "buttons"), members click them (POST
# .../messages/:id/buttons/:button_id), everyone sees who chose what, and the
# bot reads each choice once as a "button_click" event in GET
# /api/v1/bot/events with clicks_after.
class BotMessageButtonsTest < ActionDispatch::IntegrationTest
  BUTTONS = [
    { id: "approve", label: "Approve", style: "primary" },
    { id: "reject", label: "Reject", style: "danger" }
  ].freeze

  def setup
    @created_objects = []
    @user = create_user("buttons-me@example.com", "Ada")
    @other = create_user("buttons-other@example.com", "Bo")
    @outsider = create_user("buttons-out@example.com", "Outsider")
    @organization = create_organization("Buttons Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @outsider, organization: @organization, role: "member")
    @channel = create_channel("buttons-room")
    @user.ensure_membership_in(@channel)
    @other.ensure_membership_in(@channel)

    @bot = Bot.build_for(organization: @organization, created_by: @user, name: "Approvebot")
    @bot.save!
    @bot.user.ensure_membership_in(@channel)
    @message = Message.create!(user: @user, channel: @channel, content: "<div>Hello</div>")
  end

  def auth(bot = @bot)
    { "Authorization" => "Bearer #{bot.token}" }
  end

  def post_with_buttons(buttons, content: "Deploy v2?", path: "/api/v1/channels/#{@channel.id}/messages")
    post path, params: { message: { content: content }, buttons: buttons }, headers: auth, as: :json
  end

  def bot_message(buttons = BUTTONS)
    post_with_buttons(buttons)
    assert_response :success
    Message.find(response.parsed_body.dig("message", "id"))
  end

  def click(message, button_id, channel: @channel)
    post "/api/v1/channels/#{channel.id}/messages/#{message.id}/buttons/#{button_id}", as: :json
  end

  def get_events(params)
    get "/api/v1/bot/events", params: { after_id: @message.id }.merge(params), headers: auth, as: :json
    assert_response :success
    response.parsed_body
  end

  def click_events(body)
    body["events"].select { |event| event["event"] == "button_click" }
  end

  def capture_broadcasts(&block)
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }, &block)
    broadcasts
  end

  test "a bot posts a message with buttons, and a left-out style is default" do
    post_with_buttons([ { id: "approve", label: " Approve ", style: "primary" }, { id: "later", label: "Later" } ])

    assert_response :success
    json = response.parsed_body["message"]
    expected = [
      { "id" => "approve", "label" => "Approve", "style" => "primary" },
      { "id" => "later", "label" => "Later", "style" => "default" }
    ]
    assert_equal expected, json["buttons"]
    assert_equal [], json["button_choices"]
    assert_equal expected, Message.find(json["id"]).buttons
  end

  test "a bot's thread reply takes buttons too" do
    post_with_buttons(BUTTONS, path: "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/replies")

    assert_response :success
    reply = Message.find(response.parsed_body.dig("message", "id"))
    assert_equal @message.id, reply.thread_root_id
    assert_equal %w[approve reject], reply.buttons.map { |b| b["id"] }
  end

  test "invalid buttons are a 422 and post nothing" do
    six = 6.times.map { |i| { id: "b#{i}", label: "B#{i}" } }
    {
      six => "Buttons can be at most 5 per message",
      [ { id: "a", label: "A" }, { id: "a", label: "Again" } ] => "Buttons ids must be unique in a message",
      [ { id: "a", label: "x" * 41 } ] => "Buttons need a label of 1 to 40 characters",
      [ { id: "a", label: "  " } ] => "Buttons need a label of 1 to 40 characters",
      [ { id: "a b", label: "A" } ] => "Buttons need an id of 1 to 64 letters, digits, - or _",
      [ { label: "A" } ] => "Buttons need an id of 1 to 64 letters, digits, - or _",
      [ { id: "a", label: "A", style: "loud" } ] => "Buttons style must be primary, danger or default",
      "approve" => "Buttons must be a list of objects with id, label and style",
      [ "approve" ] => "Buttons must be a list of objects with id, label and style"
    }.each do |buttons, error|
      assert_no_difference -> { Message.count } do
        post_with_buttons(buttons)
      end
      assert_response :unprocessable_entity
      assert_includes response.parsed_body["errors"], error, buttons.inspect
    end
  end

  test "buttons come with files in a multipart post" do
    post "/api/v1/channels/#{@channel.id}/messages",
      params: { message: { content: "Logs attached" }, files: [ fixture_file_upload("avatar.png", "image/png") ],
        buttons: [ { id: "approve", label: "Approve", style: "primary" } ] },
      headers: auth.merge("Accept" => "application/json")

    assert_response :success
    message = Message.find(response.parsed_body.dig("message", "id"))
    assert_equal [ { "id" => "approve", "label" => "Approve", "style" => "primary" } ], message.buttons
    assert message.has_attachments?
  end

  test "an empty list is no buttons" do
    assert_nil bot_message([]).buttons
  end

  test "a person's buttons are ignored" do
    log_in_as @user
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "Hi" }, buttons: BUTTONS }, as: :json

    assert_response :success
    assert_nil Message.find(response.parsed_body.dig("message", "id")).buttons
  end

  test "a member's click is recorded, broadcast to the channel, and a second click replaces it" do
    message = bot_message
    log_in_as @user

    broadcasts = capture_broadcasts { click(message, "approve") }
    assert_response :success
    assert_equal [ [ "approve", "Ada" ] ], response.parsed_body["button_choices"].map { |c| [ c["button_id"], c.dig("user", "name") ] }

    updates = broadcasts.select { |b| b[:payload][:type] == "button_update" }
    assert_equal @channel.broadcast_recipients.map(&:id).sort, updates.map { |b| b[:user].id }.sort
    assert_includes updates.map { |b| b[:user].id }, @other.id
    payload = updates.first[:payload]
    assert_equal [ message.id, @channel.id ], [ payload[:message_id], payload[:channel_id] ]
    assert_equal "approve", payload[:button_choices].sole[:button_id]

    click(message, "reject")
    assert_equal "reject", ButtonClick.sole.button_id

    # The same choice again changes nothing
    broadcasts = capture_broadcasts { click(message, "reject") }
    assert_response :success
    assert_empty broadcasts
    assert_equal 1, ButtonClick.count
  end

  test "reads show the buttons and who chose what" do
    message = bot_message
    ButtonClick.choose!(message: message, user: @user, button_id: "approve")
    ButtonClick.choose!(message: message, user: @other, button_id: "reject")
    log_in_as @user

    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    json = response.parsed_body["messages"].find { |m| m["id"] == message.id }
    assert_equal %w[approve reject], json["buttons"].map { |b| b["id"] }
    assert_equal [ [ "approve", @user.id ], [ "reject", @other.id ] ], json["button_choices"].map { |c| [ c["button_id"], c.dig("user", "id") ] }
  end

  test "a click is members only, never a bot's, and 404s for unknown buttons, deleted messages and other organizations" do
    message = bot_message

    log_in_as @outsider
    click(message, "approve")
    assert_response :not_found

    post "/api/v1/channels/#{@channel.id}/messages/#{message.id}/buttons/approve", headers: auth, as: :json
    assert_response :forbidden

    log_in_as @user
    click(message, "unknown")
    assert_response :not_found
    click(@message, "approve")
    assert_response :not_found

    other_org = Organization.create!(name: "Elsewhere")
    @created_objects << other_org
    other_channel = Channel.create!(name: "elsewhere", organization: other_org, created_by: @outsider)
    @created_objects << other_channel
    other_message = Message.create!(user: @outsider, channel: other_channel, content: "<div>Hi</div>", buttons: BUTTONS)
    click(other_message, "approve", channel: other_channel)
    assert_response :not_found

    message.update!(deleted_at: Time.current)
    click(message, "approve")
    assert_response :not_found
    assert_equal 0, ButtonClick.count
  end

  test "an archived channel takes no clicks" do
    message = bot_message
    @channel.update!(archived_at: Time.current)
    log_in_as @user
    click(message, "approve")

    assert_response :forbidden
    assert_equal 0, ButtonClick.count
  end

  test "the bot replaces or clears its buttons, with or without new text" do
    message = bot_message
    ButtonClick.choose!(message: message, user: @user, button_id: "approve")

    # Buttons only: not marked edited, and everyone hears of it
    broadcasts = capture_broadcasts do
      patch "/api/v1/channels/#{@channel.id}/messages/#{message.id}", params: { buttons: [ { id: "done", label: "Done" } ] },
        headers: auth, as: :json
    end
    assert_response :success
    assert_equal [ "done" ], response.parsed_body.dig("message", "buttons").map { |b| b["id"] }
    # A choice of a button that is gone isn't shown
    assert_equal [], response.parsed_body.dig("message", "button_choices")
    assert_nil message.reload.edited_at
    assert broadcasts.any? { |b| b[:payload][:type] == "button_update" && b[:payload][:buttons].map { |x| x["id"] } == [ "done" ] }

    put "/api/v1/channels/#{@channel.id}/messages/#{message.id}", params: { buttons: [ { id: "a", label: "A", style: "nope" } ] },
      headers: auth, as: :json
    assert_response :unprocessable_entity
    assert_equal [ "done" ], message.reload.buttons.map { |b| b["id"] }

    # With text it is an edit
    put "/api/v1/channels/#{@channel.id}/messages/#{message.id}", params: { message: { content: "Deployed" }, buttons: nil },
      headers: auth, as: :json
    assert_response :success
    message.reload
    assert_nil message.buttons
    assert message.edited_at
    assert_equal "Deployed", message.plain_text.strip

    # An edit without buttons keeps them
    message.update!(buttons: BUTTONS)
    put "/api/v1/channels/#{@channel.id}/messages/#{message.id}", params: { message: { content: "Deploy v3?" } }, headers: auth, as: :json
    assert_response :success
    assert_equal 2, message.reload.buttons.size
  end

  test "a bot can't change another bot's buttons" do
    message = bot_message
    other_bot = Bot.build_for(organization: @organization, created_by: @user, name: "Otherbot")
    other_bot.save!
    other_bot.user.ensure_membership_in(@channel)

    put "/api/v1/channels/#{@channel.id}/messages/#{message.id}", params: { buttons: nil }, headers: auth(other_bot), as: :json
    assert_response :forbidden
    assert_equal 2, message.reload.buttons.size
  end

  test "the feed round-trips clicks_after and lists each click on the bot's messages once" do
    message = bot_message
    first = get_events({})
    assert_empty click_events(first)
    cursor = first["clicks_cursor"]
    assert_kind_of Integer, cursor

    # Not the bot's message: never in its feed
    other = Message.create!(user: @user, channel: @channel, content: "<div>Mine</div>", buttons: BUTTONS)
    ButtonClick.choose!(message: other, user: @other, button_id: "approve")
    ButtonClick.choose!(message: message, user: @user, button_id: "approve")
    ButtonClick.choose!(message: message, user: @other, button_id: "reject")
    ada, bo = ButtonClick.where(message: message).order(:id).to_a

    body = get_events(clicks_after: cursor)
    assert_equal [
      {
        "event" => "button_click", "id" => ada.id, "message_id" => message.id, "button_id" => "approve",
        "channel_id" => @channel.id, "thread_root_id" => nil, "user" => { "id" => @user.id, "name" => "Ada" },
        "clicked_at" => ada.clicked_at.iso8601(6)
      },
      {
        "event" => "button_click", "id" => bo.id, "message_id" => message.id, "button_id" => "reject",
        "channel_id" => @channel.id, "thread_root_id" => nil, "user" => { "id" => @other.id, "name" => "Bo" },
        "clicked_at" => bo.clicked_at.iso8601(6)
      }
    ], click_events(body)
    assert_equal bo.id, body["clicks_cursor"]
    assert_not body["has_more"]

    assert_empty click_events(get_events(clicks_after: body["clicks_cursor"]))

    # A changed choice comes back as a new click
    ButtonClick.choose!(message: message, user: @user, button_id: "reject")
    again = get_events(clicks_after: body["clicks_cursor"])
    assert_equal [ [ "reject", @user.id ] ], click_events(again).map { |e| [ e["button_id"], e.dig("user", "id") ] }
  end

  test "a first poll starts at the newest click, with no backlog" do
    message = bot_message
    ButtonClick.choose!(message: message, user: @user, button_id: "approve")

    body = get_events({})
    assert_equal ButtonClick.sole.id, body["clicks_cursor"]
    assert_empty click_events(get_events(clicks_after: body["clicks_cursor"]))
  end

  test "limit sizes the clicks list and has_more says more are waiting" do
    message = bot_message
    cursor = get_events({})["clicks_cursor"]
    third = create_user("buttons-third@example.com", "Cy")
    OrganizationMembership.create!(user: third, organization: @organization, role: "member")
    clicks = [ @user, @other, third ].map do |user|
      ButtonClick.choose!(message: message, user: user, button_id: "approve")
      ButtonClick.find_by!(user: user)
    end

    page = get_events(clicks_after: cursor, limit: 2)
    assert_equal clicks.first(2).map(&:id), click_events(page).map { |e| e["id"] }
    assert page["has_more"]

    rest = get_events(clicks_after: page["clicks_cursor"], limit: 2)
    assert_equal [ clicks.last.id ], click_events(rest).map { |e| e["id"] }
    assert_not rest["has_more"]
  end

  test "an invalid clicks_after is a 400" do
    get "/api/v1/bot/events", params: { after_id: 0, clicks_after: "abc" }, headers: auth, as: :json

    assert_response :bad_request
    assert_equal [ "clicks_after is invalid" ], response.parsed_body["errors"]
  end

  test "clicks in a channel the bot has left drop out" do
    message = bot_message
    cursor = get_events({})["clicks_cursor"]
    ButtonClick.choose!(message: message, user: @user, button_id: "approve")
    @bot.user.channel_memberships.destroy_all

    assert_empty click_events(get_events(clicks_after: cursor))
  end

  test "the new message in the feed carries its buttons" do
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "Hi" } }, headers: auth, as: :json
    message = Message.create!(user: @user, channel: @channel, content: "<div>Choose</div>", buttons: BUTTONS)
    ButtonClick.choose!(message: message, user: @other, button_id: "approve")

    event = get_events({})["events"].find { |e| e["id"] == message.id }
    assert_equal %w[approve reject], event["buttons"].map { |b| b["id"] }
    assert_equal [ @other.id ], event["button_choices"].map { |c| c.dig("user", "id") }
  end
end
