require "test_helper"

# A thread reply sent with "Also send to #channel" is a normal
# reply that also shows in the channel's timeline. It counts once in the
# channel's unread count, and live clients get it as a silent channel_reply.
class AlsoInChannelRepliesTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("also-in-channel-me@example.com", "Also Me")
    @other = create_user("also-in-channel-other@example.com", "Also Other")
    @bystander = create_user("also-in-channel-bystander@example.com", "Also Bystander")
    @organization = create_organization("Also In Channel Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    OrganizationMembership.create!(user: @bystander, organization: @organization, role: "member")
    @channel = create_channel("also-in-channel-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    ChannelMembership.create!(user: @bystander, channel: @channel)
    @root = MessageCreationService.create(params: { content: "<div>Root</div>" }, user: @other,
      channel: @channel, organization: @organization)
    ChannelMembership.where(channel: @channel).find_each(&:mark_as_read!)
    log_in_as @user
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def reply(content, also_in_channel: nil)
    message = { content: content }
    message[:also_in_channel] = also_in_channel unless also_in_channel.nil?
    post "/api/v1/channels/#{@channel.id}/messages/#{@root.id}/replies", params: { message: message }, as: :json
  end

  def channel_message_ids
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
    response.parsed_body["messages"].map { |m| m["id"] }
  end

  def unread(user)
    ChannelMembership.find_by!(user: user, channel: @channel).unread_count
  end

  test "a flagged reply is saved as a reply and listed in the channel index" do
    reply("<div>Also here</div>", also_in_channel: true)

    assert_response :success
    body = response.parsed_body["message"]
    assert_equal @root.id, body["thread_root_id"]
    assert body["also_in_channel"]
    flagged = Message.find(body["id"])
    assert flagged.also_in_channel?
    assert_equal 1, @root.reload.replies_count

    assert_equal [ @root.id, flagged.id ], channel_message_ids
    get "/api/v1/channels/#{@channel.id}/messages/#{@root.id}/thread", as: :json
    assert_equal [ flagged.id ], response.parsed_body["replies"].map { |m| m["id"] }
  end

  test "an unflagged reply stays out of the channel index" do
    reply("<div>Thread only</div>")
    plain = Message.find(response.parsed_body["message"]["id"])
    reply("<div>Explicitly not</div>", also_in_channel: false)
    unflagged = Message.find(response.parsed_body["message"]["id"])

    assert_not plain.also_in_channel?
    assert_not unflagged.also_in_channel?
    assert_equal [ @root.id ], channel_message_ids
  end

  test "the channel show payload and a message link include the flagged reply" do
    reply("<div>Also here</div>", also_in_channel: true)
    flagged_id = response.parsed_body["message"]["id"]

    get "/api/v1/channels/#{@channel.id}", params: { include: "messages" }, as: :json
    assert_response :success
    assert_includes response.parsed_body["messages"].map { |m| m["id"] }, flagged_id

    # A link to it still centres on the root and opens the thread
    get "/api/v1/channels/#{@channel.id}/messages", params: { around: flagged_id }, as: :json
    assert_response :success
    assert_equal @root.id, response.parsed_body["target_thread_root_id"]
    assert_includes response.parsed_body["messages"].map { |m| m["id"] }, flagged_id
  end

  test "a non-member previewing the public channel reads the flagged reply but can't send one" do
    reply("<div>Also here</div>", also_in_channel: true)
    outsider = create_user("also-in-channel-outsider@example.com", "Outsider")
    OrganizationMembership.create!(user: outsider, organization: @organization, role: "member")
    log_in_as outsider

    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
    assert_includes response.body, "Also here"

    post "/api/v1/channels/#{@channel.id}/messages/#{@root.id}/replies",
      params: { message: { content: "<div>Sneaky</div>", also_in_channel: true } }, as: :json
    assert_response :not_found
  end

  test "a flagged reply counts once in the channel for everyone but the sender" do
    reply("<div>Also here</div>", also_in_channel: true)

    assert_equal 1, unread(@other)
    assert_equal 1, unread(@bystander)
    assert_equal 0, unread(@user)
  end

  test "an unflagged reply leaves the channel unread for everyone, participants too" do
    reply("<div>Thread only</div>")

    assert_equal 0, unread(@other)
    assert_equal 0, unread(@bystander)
  end

  test "live clients get a silent channel_reply and no second notification" do
    deliveries = record_deliveries { reply("<div>Also here</div>", also_in_channel: true) }
    reply_id = response.parsed_body["message"]["id"]

    channel_replies = deliveries.select { |_, p| p[:type] == "channel_reply" }
    assert_equal [ @user.id, @other.id, @bystander.id ].sort, channel_replies.map(&:first).sort
    channel_replies.each do |_, payload|
      assert_equal reply_id, payload[:message][:id]
      assert payload[:message][:also_in_channel]
      assert_equal @root.id, payload[:message][:thread_root_id]
    end

    types = deliveries.map { |_, p| p[:type] }
    assert_not_includes types, "new_message"
    assert_not_includes types, "mention"
    assert_equal [ @other.id ], deliveries.select { |_, p| p[:type] == "thread_reply" }.map(&:first)
  end

  test "an unflagged reply sends no channel_reply" do
    deliveries = record_deliveries { reply("<div>Thread only</div>") }

    assert_not deliveries.any? { |_, p| p[:type] == "channel_reply" }
  end

  test "a flagged reply can be marked unread from the channel, an unflagged one cannot" do
    reply("<div>Thread only</div>")
    plain_id = response.parsed_body["message"]["id"]
    log_in_as @other
    post "/api/v1/channels/#{@channel.id}/messages/#{plain_id}/mark_unread", as: :json
    assert_response :not_found

    log_in_as @user
    reply("<div>Also here</div>", also_in_channel: true)
    flagged_id = response.parsed_body["message"]["id"]
    log_in_as @other
    post "/api/v1/channels/#{@channel.id}/messages/#{flagged_id}/mark_unread", as: :json
    assert_response :success
    assert_equal 1, response.parsed_body["unread_count"]
  end

  test "editing changes the flag on nothing" do
    reply("<div>Also here</div>", also_in_channel: true)
    flagged = Message.find(response.parsed_body["message"]["id"])

    patch "/api/v1/channels/#{@channel.id}/messages/#{flagged.id}",
      params: { message: { content: "<div>Edited</div>", also_in_channel: false } }, as: :json
    assert_response :success
    assert flagged.reload.also_in_channel?
    assert_includes channel_message_ids, flagged.id
  end
end
