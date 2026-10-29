require "test_helper"

# PCORE-127: GET /api/v1/channels/:id/messages?around=:message_id loads the
# history around one message for message links. It is scoped exactly like the
# index: only members of the channel, in the current organization, get it.
class MessagesAroundApiTest < ActionDispatch::IntegrationTest
  HALF = ApplicationConstants::MESSAGES_AROUND_HALF_PAGE

  def setup
    @created_objects = []
    @user = create_user("around-api-me@example.com", "Around Me")
    @other = create_user("around-api-other@example.com", "Around Other")
    @organization = create_organization("Around Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("around-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def send_messages(count, channel: @channel)
    Array.new(count) { |i| Message.create!(user: @other, channel: channel, content: "<div>Message #{i}</div>") }
  end

  def around(message, channel: @channel)
    get "/api/v1/channels/#{channel.id}/messages", params: { around: message.id }, as: :json
  end

  test "returns the page of history around an old message, oldest first" do
    messages = send_messages(60)
    target = messages[20]

    around(target)

    assert_response :success
    body = response.parsed_body
    assert_equal messages[(20 - HALF)..(20 + HALF)].map(&:id), body["messages"].map { |m| m["id"] }
    assert_equal target.id, body["target_id"]
    assert_nil body["target_thread_root_id"]
    assert body["has_more"]
    assert body["has_newer"]
    assert_equal messages[20 - HALF].id, body["oldest_id"]
  end

  test "says when the window reaches either end of the channel" do
    messages = send_messages(5)

    around(messages[1])

    body = response.parsed_body
    assert_equal messages.map(&:id), body["messages"].map { |m| m["id"] }
    assert_not body["has_more"]
    assert_not body["has_newer"]
  end

  test "a reply is centred on its thread root and names the thread" do
    messages = send_messages(3)
    root = messages[1]
    reply = Message.create!(user: @other, channel: @channel, thread_root: root, content: "<div>A reply</div>")

    around(reply)

    assert_response :success
    body = response.parsed_body
    assert_equal messages.map(&:id), body["messages"].map { |m| m["id"] }
    assert_equal reply.id, body["target_id"]
    assert_equal root.id, body["target_thread_root_id"]
  end

  test "a non-member gets not found, never content" do
    secret = Channel.create!(name: "around-api-secret", kind: :private_channel, organization: @organization, created_by: @other)
    ChannelMembership.create!(user: @other, channel: secret)
    message = Message.create!(user: @other, channel: secret, content: "<div>secret plans</div>")

    around(message, channel: secret)

    assert_response :not_found
    assert_not_includes response.body, "secret plans"
  end

  test "a non-member of a public channel gets the page too, like the index, for the preview" do
    ChannelMembership.where(user: @user, channel: @channel).destroy_all
    message = send_messages(1).first

    around(message)

    assert_response :success
    assert_equal message.id, response.parsed_body["target_id"]
  end

  test "a message from another channel, even one the user is in, is not found here" do
    elsewhere = create_channel("around-api-elsewhere")
    ChannelMembership.create!(user: @user, channel: elsewhere)
    message = send_messages(1, channel: elsewhere).first

    around(message)

    assert_response :not_found
  end

  test "a channel in another organization is not found" do
    other_org = Organization.create!(name: "Around Api Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: @user, organization: other_org, role: "member")
    channel = Channel.create!(name: "around-api-other-org", organization: other_org, created_by: @user)
    ChannelMembership.create!(user: @user, channel: channel)
    message = send_messages(1, channel: channel).first

    # The current organization is still the first one
    around(message, channel: channel)

    assert_response :not_found
    assert_not_includes response.body, "Message 0"
  end

  test "a deleted message is not found" do
    message = send_messages(3).second
    message.update_columns(deleted_at: Time.current)

    around(message)

    assert_response :not_found
    assert_not_includes response.body, "Message 1"
  end

  test "an unknown id is not found" do
    get "/api/v1/channels/#{@channel.id}/messages", params: { around: "nope" }, as: :json

    assert_response :not_found
  end

  test "the mentions list says which thread a mentioned reply is in" do
    root = send_messages(1).first
    reply = Message.create!(user: @other, channel: @channel, thread_root: root, content: "<div>Hi Around Me</div>")
    Mention.create!(message: reply, user: @user)

    get "/api/v1/mentions", as: :json

    assert_equal root.id, response.parsed_body["mentions"].sole.dig("message", "thread_root_id")
  end
end
