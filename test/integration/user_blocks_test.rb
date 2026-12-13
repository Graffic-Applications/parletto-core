require "test_helper"
require "minitest/mock"

# "Block user": GET/POST /api/v1/blocks and DELETE /api/v1/blocks/:user_id,
# private to the blocker. What the blocked person sends in a DM is not
# delivered to the blocker: no live message, unread count, mention or thread
# event. Channels are untouched (the client collapses the messages), and an
# owner's DMs are still delivered.
class UserBlocksTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("blocks-owner@example.com", "Olive Owner")
    @organization = create_organization("Blocks Org")
    @me = member("blocks-me@example.com", "Mia Me")
    @pest = member("blocks-pest@example.com", "Pat Pest")
    @friend = member("blocks-friend@example.com", "Fay Friend")
    @dm = Channel.find_or_create_dm([ @me.id, @pest.id ], @organization)
    log_in_as @me
  end

  def member(email, name, role: "member")
    user = create_user(email, name)
    OrganizationMembership.create!(user: user, organization: @organization, role: role)
    user
  end

  def block(user)
    post "/api/v1/blocks", params: { user_id: user.id }, as: :json
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def send_as(user, content, channel: @dm)
    MessageCreationService.create(params: { content: content }, user: user, channel: channel, organization: @organization)
  end

  def reply_as(user, root, content)
    ThreadReplyService.create(message: Message.new(content: content), user: user, channel: root.channel,
      root_message: root, organization: @organization)
  end

  def unread_count(user, channel)
    ChannelMembership.find_by!(user: user, channel: channel).unread_count
  end

  def mention_chip(name)
    %(<figure data-trix-attachment='{"content":"<span class=\\"mention\\">#{name}</span>","contentType":"text/x-mention"}'></figure>)
  end

  test "a member blocks someone, privately, and lists them" do
    block(@pest)

    assert_response :success
    assert_equal [ @me, @pest ], [ UserBlock.sole.blocker, UserBlock.sole.blocked ]
    assert_equal({ "user_id" => @pest.id, "name" => "Pat Pest" }, response.parsed_body["block"].except("blocked_at"))

    get "/api/v1/blocks", as: :json
    assert_equal [ @pest.id ], response.parsed_body["user_ids"]
    assert_equal [ "Pat Pest" ], response.parsed_body["blocks"].map { |entry| entry["name"] }
  end

  test "blocking twice is idempotent, and unblocking removes it" do
    block(@pest)
    block(@pest)
    assert_equal 1, UserBlock.count

    delete "/api/v1/blocks/#{@pest.id}", as: :json
    assert_response :success
    assert_equal 0, UserBlock.count

    delete "/api/v1/blocks/#{@pest.id}", as: :json
    assert_response :success
  end

  test "nobody blocks themselves, nor someone outside the organization" do
    block(@me)
    assert_response :unprocessable_entity

    stranger = create_user("blocks-stranger@example.com", "Sam Stranger")
    block(stranger)
    assert_response :not_found
    assert_equal 0, UserBlock.count
  end

  test "a guest can only block the people they can see" do
    guest = member("blocks-guest@example.com", "Gus Guest", role: "guest")
    room = Channel.create!(name: "guest-room", organization: @organization, created_by: @user, kind: :private_channel)
    ChannelMembership.create!(user: guest, channel: room)
    ChannelMembership.create!(user: @friend, channel: room)
    log_in_as guest

    block(@pest)
    assert_response :not_found
    block(@friend)
    assert_response :success
  end

  test "the blocked person's lists show nothing of the block" do
    UserBlock.create!(blocker: @me, blocked: @pest)
    log_in_as @pest

    get "/api/v1/blocks", as: :json
    assert_equal [], response.parsed_body["user_ids"]
  end

  test "a DM from someone the member blocked reaches the sender but not them" do
    UserBlock.create!(blocker: @me, blocked: @pest)

    deliveries = record_deliveries { send_as(@pest, "<div>Answer me</div>") }

    message = @dm.messages.last
    assert message.persisted?, "the blocked person's send succeeds"
    assert_equal [ @pest.id ], deliveries.map(&:first).uniq
    assert_equal 0, unread_count(@me, @dm)
  end

  test "a DM from someone else still reaches the member" do
    UserBlock.create!(blocker: @me, blocked: @pest)
    dm = Channel.find_or_create_dm([ @me.id, @friend.id ], @organization)

    deliveries = record_deliveries { send_as(@friend, "<div>Lunch?</div>", channel: dm) }

    assert_includes deliveries.map(&:first), @me.id
    assert_equal 1, unread_count(@me, dm)
  end

  test "in a group DM only the blocker misses the blocked person's messages" do
    UserBlock.create!(blocker: @me, blocked: @pest)
    group = Channel.find_or_create_dm([ @me.id, @pest.id, @friend.id ], @organization)

    deliveries = record_deliveries { send_as(@pest, "<div>Hi all #{mention_chip('@Mia Me')}</div>", channel: group) }

    recipients = deliveries.map(&:first).uniq
    assert_includes recipients, @friend.id
    assert_not_includes recipients, @me.id
    assert_equal 0, unread_count(@me, group)
    assert_equal 1, unread_count(@friend, group)
    assert_empty Mention.where(user: @me), "the blocker is not mentioned"
  end

  test "thread replies in the DM from the blocked person reach the sender only" do
    root = send_as(@me, "<div>Question</div>")
    UserBlock.create!(blocker: @me, blocked: @pest)

    deliveries = record_deliveries { reply_as(@pest, root, "<div>Reply</div>") }

    assert_equal [ @pest.id ], deliveries.map(&:first).uniq
    assert_equal 0, ThreadParticipation.find_by!(user: @me, root_message: root).unread_count
  end

  test "an owner's DM is still delivered to someone who blocked them" do
    UserBlock.create!(blocker: @me, blocked: @user)
    dm = Channel.find_or_create_dm([ @me.id, @user.id ], @organization)

    deliveries = record_deliveries { send_as(@user, "<div>About your report</div>", channel: dm) }

    assert_includes deliveries.map(&:first), @me.id
    assert_equal 1, unread_count(@me, dm)
  end

  test "channel messages from a blocked person are still delivered, for the client to collapse" do
    UserBlock.create!(blocker: @me, blocked: @pest)
    room = Channel.create!(name: "blocks-room", organization: @organization, created_by: @user)
    ChannelMembership.create!(user: @me, channel: room)
    ChannelMembership.create!(user: @pest, channel: room)

    deliveries = record_deliveries { send_as(@pest, "<div>Hello room</div>", channel: room) }

    assert_includes deliveries.map(&:first), @me.id
    assert_equal 1, unread_count(@me, room)
  end

  test "the blocker's recent DMs leave out the one with the blocked person" do
    send_as(@pest, "<div>Hey</div>")
    get "/api/v1/channels/direct_messages", as: :json
    assert_includes response.parsed_body["channels"].map { |channel| channel["id"] }, @dm.id

    block(@pest)
    send_as(@pest, "<div>Hey again</div>")

    get "/api/v1/channels/direct_messages", as: :json
    assert_not_includes response.parsed_body["channels"].map { |channel| channel["id"] }, @dm.id
  end

  test "a block holds in every organization the two share" do
    other = Organization.create!(name: "Blocks Other Org")
    @created_objects << other
    OrganizationMembership.create!(user: @me, organization: other, role: "owner")
    OrganizationMembership.create!(user: @pest, organization: other, role: "member")
    UserBlock.create!(blocker: @me, blocked: @pest)
    dm = Channel.find_or_create_dm([ @me.id, @pest.id ], other)

    MessageCreationService.create(params: { content: "<div>Over here</div>" }, user: @pest, channel: dm, organization: other)

    assert_equal 0, unread_count(@me, dm)
  end

  test "deleting the account drops the blocks it made" do
    UserBlock.create!(blocker: @me, blocked: @pest)

    @me.anonymize!

    assert_equal 0, UserBlock.count
  end
end
