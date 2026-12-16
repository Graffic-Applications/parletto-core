require "test_helper"

# Pinned messages per channel. GET/POST /api/v1/channels/:id/pins
# and DELETE /api/v1/channels/:id/pins/:message_id are scoped exactly like the
# messages index: only members of the channel, in the current organization.
class PinsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("pins-api-me@example.com", "Pins Me")
    @other = create_user("pins-api-other@example.com", "Pins Other")
    @organization = create_organization("Pins Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("pins-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def send_message(text, channel: @channel, thread_root: nil)
    Message.create!(user: @other, channel: channel, thread_root: thread_root, content: "<div>#{text}</div>")
  end

  def pin(message, channel: @channel)
    post "/api/v1/channels/#{channel.id}/pins", params: { message_id: message.id }, as: :json
  end

  def unpin(message, channel: @channel)
    delete "/api/v1/channels/#{channel.id}/pins/#{message.id}", as: :json
  end

  def list(channel: @channel)
    get "/api/v1/channels/#{channel.id}/pins", as: :json
  end

  def capture_broadcasts(&block)
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }, &block)
    broadcasts
  end

  test "a member pins a message, recording who pinned it, and members hear about it" do
    message = send_message("Release checklist")

    broadcasts = capture_broadcasts { pin(message) }

    assert_response :success
    pin = Pin.sole
    assert_equal [ message, @channel, @user ], [ pin.message, pin.channel, pin.pinned_by ]
    body = response.parsed_body["pin"]
    assert_equal message.id, body["message_id"]
    assert_equal "Pins Me", body.dig("pinned_by", "name")
    assert_equal "Release checklist", body.dig("message", "excerpt")
    assert_equal "Pins Other", body.dig("message", "user", "name")

    updates = broadcasts.select { |b| b[:payload][:type] == "pin_update" }
    assert_equal [ @user.id, @other.id ].sort, updates.map { |b| b[:user].id }.sort
    assert_equal({ type: "pin_update", channel_id: @channel.id, message_id: message.id, pinned: true, pin_count: 1 },
      updates.first[:payload])
  end

  test "a thread reply can be pinned, and the list says which thread it is in" do
    root = send_message("Root")
    reply = send_message("A reply worth keeping", thread_root: root)

    pin(reply)
    list

    assert_response :success
    entry = response.parsed_body["pins"].sole
    assert_equal reply.id, entry["message_id"]
    assert_equal root.id, entry["thread_root_id"]
  end

  test "pinning twice keeps one pin by the first person to pin it" do
    message = send_message("Once only")
    Pin.create!(message: message, channel: @channel, pinned_by: @other)

    broadcasts = capture_broadcasts { pin(message) }

    assert_response :success
    assert_equal @other, Pin.sole.pinned_by
    assert_empty broadcasts
  end

  test "a member unpins a message pinned by someone else, and members hear about it" do
    message = send_message("Old news")
    Pin.create!(message: message, channel: @channel, pinned_by: @other)

    broadcasts = capture_broadcasts { unpin(message) }

    assert_response :success
    assert_empty Pin.all
    assert_equal({ type: "pin_update", channel_id: @channel.id, message_id: message.id, pinned: false, pin_count: 0 },
      broadcasts.first[:payload])
  end

  test "unpinning a message that isn't pinned is fine and says nothing" do
    message = send_message("Never pinned")

    broadcasts = capture_broadcasts { unpin(message) }

    assert_response :success
    assert_empty broadcasts
  end

  test "lists the channel's pins newest pin first, with author, excerpt and who pinned it" do
    first = send_message("First pinned")
    second = send_message("Second pinned " + "word " * 60)
    elsewhere = create_channel("pins-api-elsewhere")
    ChannelMembership.create!(user: @user, channel: elsewhere)
    Pin.create!(message: send_message("Other channel", channel: elsewhere), channel: elsewhere, pinned_by: @user)
    Pin.create!(message: second, channel: @channel, pinned_by: @other, created_at: 2.minutes.ago)
    Pin.create!(message: first, channel: @channel, pinned_by: @user, created_at: 1.minute.ago)

    list

    assert_response :success
    pins = response.parsed_body["pins"]
    assert_equal [ first.id, second.id ], pins.map { |p| p["message_id"] }
    assert_equal [ "Pins Me", "Pins Other" ], pins.map { |p| p.dig("pinned_by", "name") }
    assert_equal [ "Pins Other" ], pins.map { |p| p.dig("message", "user", "name") }.uniq
    assert_operator pins.second.dig("message", "excerpt").length, :<=, Pin::EXCERPT_LENGTH
    assert pins.second.dig("message", "excerpt").start_with?("Second pinned word")
  end

  test "a non-member of a public channel can list its pins for the preview, but not pin or unpin" do
    message = send_message("Members only")
    Pin.create!(message: message, channel: @channel, pinned_by: @other)
    ChannelMembership.where(user: @user, channel: @channel).destroy_all

    list
    assert_response :success
    assert_equal [ message.id ], response.parsed_body["pins"].map { |p| p["message_id"] }

    unpin(message)
    assert_response :not_found
    assert Pin.exists?(message: message)

    other = send_message("Another")
    pin(other)
    assert_response :not_found
    assert_not Pin.exists?(message: other)
  end

  test "a private channel's pins are not found for a non-member" do
    secret = Channel.create!(name: "pins-api-secret", kind: :private_channel, organization: @organization, created_by: @other)
    @created_objects << secret
    ChannelMembership.create!(user: @other, channel: secret)
    message = send_message("secret plans", channel: secret)
    Pin.create!(message: message, channel: secret, pinned_by: @other)

    list(channel: secret)

    assert_response :not_found
    assert_not_includes response.body, "secret plans"
  end

  test "a message from another channel, even one the user is in, can't be pinned here" do
    elsewhere = create_channel("pins-api-elsewhere")
    ChannelMembership.create!(user: @user, channel: elsewhere)
    message = send_message("Wrong room", channel: elsewhere)

    pin(message)

    assert_response :not_found
    assert_empty Pin.all
  end

  test "a channel in another organization is not found" do
    other_org = Organization.create!(name: "Pins Api Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: @user, organization: other_org, role: "member")
    channel = Channel.create!(name: "pins-api-other-org", organization: other_org, created_by: @user)
    ChannelMembership.create!(user: @user, channel: channel)
    message = send_message("Other org", channel: channel)
    Pin.create!(message: message, channel: channel, pinned_by: @user)

    # The current organization is still the first one
    list(channel: channel)
    assert_response :not_found
    assert_not_includes response.body, "Other org"

    unpin(message, channel: channel)
    assert_response :not_found
    assert Pin.exists?(message: message)
  end

  test "a deleted message can't be pinned" do
    message = send_message("Gone")
    message.update_columns(deleted_at: Time.current)

    pin(message)

    assert_response :not_found
    assert_empty Pin.all
  end

  test "deleting a message removes its pin and tells members" do
    message = Message.create!(user: @user, channel: @channel, content: "<div>Mine to delete</div>")
    Pin.create!(message: message, channel: @channel, pinned_by: @other)

    broadcasts = capture_broadcasts do
      delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
    end

    assert_response :success
    assert_not Pin.exists?(message: message)
    assert_includes broadcasts.map { |b| b[:payload] },
      { type: "pin_update", channel_id: @channel.id, message_id: message.id, pinned: false, pin_count: 0 }

    list
    assert_empty response.parsed_body["pins"]
  end

  def pin_lines(channel = @channel)
    channel.messages.where(kind: Message::SYSTEM_PIN_KIND)
  end

  test "pinning posts a system line in the pinner's name that everyone hears; unpinning and re-pinning a pinned message post none" do
    message = send_message("Worth a pin")

    broadcasts = capture_broadcasts { pin(message) }

    line = pin_lines.sole
    assert_equal "Pins Me pinned a message to this channel", line.plain_text
    assert_equal @user, line.user
    lines = broadcasts.select { |b| b[:payload][:type] == "system_message" }
    assert_equal [ @user.id, @other.id ].sort, lines.map { |b| b[:user].id }.sort

    pin(message)
    unpin(message)
    assert_equal 1, pin_lines.count
  end

  test "pinning in a DM says this conversation" do
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    message = send_message("Our plan", channel: dm)

    pin(message, channel: dm)

    assert_response :success
    assert_equal "Pins Me pinned a message to this conversation", pin_lines(dm).sole.plain_text
  end

  test "pinning posts no line when the organization turned channel activity lines off" do
    @organization.update!(join_messages_enabled: false)

    pin(send_message("Quiet pin"))

    assert_response :success
    assert_equal 1, Pin.count
    assert_empty pin_lines
  end

  test "destroying a message destroys its pin" do
    message = send_message("Destroyed")
    Pin.create!(message: message, channel: @channel, pinned_by: @user)

    message.destroy!

    assert_empty Pin.all
  end
end
