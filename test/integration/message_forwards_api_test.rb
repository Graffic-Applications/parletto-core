require "test_helper"

# PCORE-222: POST /api/v1/messages/:message_id/forward posts a forward of a
# message the user can read into a channel or DM they are a member of. Every
# viewer of the forward gets its card only if they can read the original.
class MessageForwardsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("forward-api-me@example.com", "Forward Me")
    @teammate = create_user("forward-api-teammate@example.com", "Forward Teammate")
    @outsider = create_user("forward-api-outsider@example.com", "Forward Outsider")
    @organization = create_organization("Forward Api Org")
    [ @teammate, @outsider ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end

    @channel = create_channel("forward-api-room")
    [ @user, @teammate, @outsider ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    @private_channel = Channel.create!(name: "forward-api-private", kind: :private_channel,
      organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @private_channel)
    ChannelMembership.create!(user: @teammate, channel: @private_channel)
    @dm = Channel.find_or_create_dm([ @user.id, @outsider.id ], @organization)

    @message = Message.create!(user: @teammate, channel: @channel, content: "<div>Release is on Friday</div>")
    @secret = Message.create!(user: @teammate, channel: @private_channel, content: "<div>secret salary numbers</div>")
    log_in_as @user
  end

  def forward(message, to:, comment: nil)
    post "/api/v1/messages/#{message.id}/forward", params: { channel_id: to.id, comment: comment }.compact, as: :json
  end

  def dm_history_as(user)
    log_in_as user
    get "/api/v1/channels/#{@dm.id}/messages", as: :json
    assert_response :success
    response.parsed_body["messages"].last
  end

  test "forwarding to a DM posts the comment with a card of the original" do
    forward(@message, to: @dm, comment: "FYI <b>this</b>\nsee below")

    assert_response :created
    forwarded = Message.find_by!(channel: @dm)
    assert_equal [ @user, @message ], [ forwarded.user, forwarded.forwarded_message ]
    assert_equal "<div>FYI &lt;b&gt;this&lt;/b&gt;<br>see below</div>", forwarded.content.body.to_html.strip

    card = response.parsed_body.dig("message", "forwarded")
    assert_equal true, card["available"]
    assert_equal @message.id, card["id"]
    assert_equal @channel.id, card["channel_id"]
    assert_equal({ "id" => @channel.id, "name" => "forward-api-room", "kind" => "public_channel" }, card["channel"])
    assert_equal "Forward Teammate", card.dig("user", "name")
    assert_equal "Release is on Friday", card["excerpt"]
    assert_equal @message.created_at.iso8601, card["created_at"]
  end

  test "the comment is optional" do
    forward(@message, to: @channel, comment: "   ")

    assert_response :created
    assert_equal "", response.parsed_body.dig("message", "content").to_s.gsub(/<[^>]*>|\s/, "")
    assert response.parsed_body.dig("message", "forwarded", "available")
  end

  test "a thread reply can be forwarded and its card knows its thread" do
    reply = Message.create!(user: @teammate, channel: @channel, thread_root: @message, content: "<div>In the thread</div>")

    forward(reply, to: @dm)

    assert_response :created
    assert_equal @message.id, response.parsed_body.dig("message", "forwarded", "thread_root_id")
  end

  test "forwarding from a private channel to a DM shows the card only to its members" do
    forward(@secret, to: @dm, comment: "Look at this")
    assert_response :created
    assert_includes response.body, "secret salary numbers"

    outsider_view = dm_history_as(@outsider)
    assert_equal "Look at this", outsider_view["content"].gsub(/<[^>]*>/, "").strip
    assert_equal({ "available" => false }, outsider_view["forwarded"])
    assert_not_includes response.body, "secret"
    assert_not_includes response.body, "forward-api-private"

    assert_equal true, dm_history_as(@user).dig("forwarded", "available")
  end

  test "the live broadcast of a forward is presented for each recipient" do
    broadcasts = []
    NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
      forward(@secret, to: @dm)
    end
    assert_response :created

    cards = broadcasts.select { |b| b[:payload][:message] }.to_h { |b| [ b[:user], b[:payload][:message][:forwarded] ] }
    assert_equal({ available: false }, cards[@outsider])
    assert_equal true, cards[@user][:available]
    assert_not_includes cards[@outsider].to_json, "secret"
  end

  test "the card goes unavailable when the original is deleted" do
    forward(@message, to: @dm)
    @message.update!(deleted_at: Time.current)

    assert_equal({ "available" => false }, dm_history_as(@outsider)["forwarded"])
  end

  test "a message the user can't read can't be forwarded" do
    log_in_as @outsider

    forward(@secret, to: @dm)

    assert_response :not_found
    assert_equal 0, Message.where(channel: @dm).count
    assert_not_includes response.body, "secret"
  end

  test "a deleted message can't be forwarded" do
    @message.update!(deleted_at: Time.current)

    forward(@message, to: @dm)

    assert_response :not_found
  end

  test "the destination must be a channel or DM the user is in, not archived" do
    other_dm = Channel.find_or_create_dm([ @user.id, @teammate.id ], @organization)
    log_in_as @outsider
    forward(@message, to: other_dm)
    assert_response :not_found
    forward(@message, to: @private_channel)
    assert_response :not_found

    log_in_as @user
    archived = create_channel("forward-api-archived")
    ChannelMembership.create!(user: @user, channel: archived)
    archived.update!(archived_at: Time.current)
    forward(@message, to: archived)
    assert_response :not_found

    assert_equal 0, Message.where.not(forwarded_message_id: nil).count
  end

  test "messages and channels of another organization can't be used" do
    other_org = Organization.create!(name: "Forward Other Org")
    @created_objects << other_org
    OrganizationMembership.create!(user: @user, organization: other_org, role: "member")
    other_channel = other_org.channels.find_by!(name: "General")
    ChannelMembership.find_or_create_by!(user: @user, channel: other_channel)
    other_message = Message.create!(user: @user, channel: other_channel, content: "<div>elsewhere</div>")

    forward(other_message, to: @dm)
    assert_response :not_found
    forward(@message, to: other_channel)
    assert_response :not_found
  end

  test "the postable search lists the user's channels, private ones too, but not archived ones" do
    archived = create_channel("forward-api-archived")
    ChannelMembership.create!(user: @user, channel: archived)
    archived.update!(archived_at: Time.current)
    create_channel("forward-api-not-mine")

    get "/api/v1/channels/search", params: { q: "forward-api", postable: "true" }, as: :json

    assert_response :success
    names = response.parsed_body["channels"].map { |c| c["name"] }
    assert_equal %w[forward-api-private forward-api-room].sort, names.sort
  end
end
