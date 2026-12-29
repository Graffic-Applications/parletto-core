require "test_helper"
require "minitest/mock"

# POST/DELETE /api/v1/channels/:channel_id/messages/:id/follow: following a
# thread without replying, as Slack's "Follow thread", and unfollowing one,
# also one the user replied to (PCORE-858). A followed thread lists on the
# Threads page and its replies notify the follower like a replier; an
# unfollowed one leaves both until they reply or are mentioned again.
class ThreadFollowTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("follow-me@example.com", "Follow Me")
    @author = create_user("follow-author@example.com", "Follow Author")
    @replier = create_user("follow-replier@example.com", "Follow Replier")
    @organization = create_organization("Follow Org")
    @channel = create_channel("follow-room")
    [ @author, @replier ].each { |user| OrganizationMembership.create!(user: user, organization: @organization, role: "member") }
    [ @user, @author, @replier ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }

    @root = MessageCreationService.create(params: { content: "<div>Root</div>" }, user: @author,
      channel: @channel, organization: @organization)
    reply_as(@replier, "First")
    log_in_as @user
  end

  def reply_as(user, text)
    result = ThreadReplyService.create(message: Message.new(content: "<div>#{text}</div>"), user: user,
      channel: @channel, root_message: @root, organization: @organization)
    assert result.success, result.errors.inspect
    result.message
  end

  def follow_path(message = @root, channel: @channel)
    "/api/v1/channels/#{channel.id}/messages/#{message.id}/follow"
  end

  def follow
    post follow_path, as: :json
    assert_response :success
    assert_equal true, response.parsed_body["following"]
  end

  def unfollow
    delete follow_path, as: :json
    assert_response :success
    assert_equal false, response.parsed_body["following"]
  end

  def thread_ids
    get "/api/v1/threads", as: :json
    assert_response :success
    response.parsed_body["threads"].map { |thread| thread["id"] }
  end

  # Who gets "thread_reply", the in-app notification, for a reply by +user+
  def notified_by_reply(user, text = "Another")
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << user.id if payload[:type] == "thread_reply" }
    NotificationBroadcaster.stub(:deliver, recorder) { reply_as(user, text) }
    deliveries.sort
  end

  def following_in_json
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
    response.parsed_body["messages"].find { |message| message["id"] == @root.id }["following"]
  end

  test "following a thread without replying lists it, notifies of replies and pushes to the follower" do
    assert_not_includes thread_ids, @root.id
    assert_not_includes notified_by_reply(@replier), @user.id
    assert_equal false, following_in_json

    follow

    participation = ThreadParticipation.find_by!(user: @user, root_message: @root)
    assert participation.following
    assert_equal 0, @root.replies.where(user: @user).count
    assert_includes thread_ids, @root.id
    assert_equal true, following_in_json
    assert_includes Message.follower_ids(@root.id), @user.id

    assert_equal [ @author.id, @user.id ].sort, notified_by_reply(@replier, "For the follower")
    assert_includes ThreadParticipants.ids(@root.replies.order(:id).last), @user.id
    get "/api/v1/threads/unread", as: :json
    assert_equal 1, response.parsed_body["unread_threads"]
  end

  test "the follower is never notified of their own reply" do
    follow
    assert_not_includes notified_by_reply(@user), @user.id
  end

  test "following follows a muted thread again and works from a reply" do
    ThreadParticipation.find_or_create_by!(user: @user, root_message: @root).update!(muted: true)
    post follow_path(@root.replies.first), as: :json
    assert_response :success
    assert_equal false, response.parsed_body["muted"]
    assert_includes notified_by_reply(@replier), @user.id
  end

  test "unfollowing a thread they replied to takes it out of Threads and stops its notifications" do
    reply_as(@user, "I chime in")
    assert_includes thread_ids, @root.id

    reply_as(@replier, "Unread")
    unfollow

    assert_equal 0, ThreadParticipation.find_by!(user: @user, root_message: @root).unread_count
    assert_not_includes thread_ids, @root.id
    assert_equal false, following_in_json
    assert_not_includes Message.follower_ids(@root.id), @user.id
    assert_not_includes notified_by_reply(@replier), @user.id
    assert_equal 1, @root.replies.where(user: @user).count, "their reply stays"
  end

  test "a reply after unfollowing doesn't follow again; replying again does" do
    follow
    unfollow
    assert_not_includes notified_by_reply(@replier), @user.id
    assert_not_includes thread_ids, @root.id

    reply_as(@user, "Back again")

    assert_includes thread_ids, @root.id
    assert_includes notified_by_reply(@replier), @user.id
  end

  test "being mentioned in a reply after unfollowing follows again" do
    reply_as(@user, "Mine")
    unfollow

    notified = notified_by_reply(@replier, "Ping @channel")

    assert_includes notified, @user.id
    assert_includes thread_ids, @root.id
  end

  test "the root author can unfollow their own thread" do
    log_in_as @author
    unfollow
    assert_not_includes notified_by_reply(@replier), @author.id
    assert_not_includes thread_ids, @root.id
  end

  test "a non-member gets a 404" do
    outsider = create_user("follow-outsider@example.com", "Follow Outsider")
    OrganizationMembership.create!(user: outsider, organization: @organization, role: "member")
    private_room = create_channel("follow-private")
    private_room.update!(kind: :private_channel)
    ChannelMembership.create!(user: @author, channel: private_room)
    root = Message.create!(user: @author, channel: private_room, content: "<div>Hidden</div>")
    log_in_as outsider

    post follow_path(root, channel: private_room), as: :json
    assert_response :not_found
    delete follow_path(root, channel: private_room), as: :json
    assert_response :not_found
  end

  test "bots get a 403 on both routes" do
    bot = Bot.build_for(organization: @organization, created_by: @author, name: "Follow bot")
    bot.save!
    bot.user.ensure_membership_in(@channel)
    auth = { "Authorization" => "Bearer #{bot.token}" }

    post follow_path, headers: auth, as: :json
    assert_response :forbidden
    delete follow_path, headers: auth, as: :json
    assert_response :forbidden
    assert_not ThreadParticipation.exists?(user: bot.user, root_message: @root, following: true)
  end

  test "bots don't see following in the message JSON" do
    bot = Bot.build_for(organization: @organization, created_by: @author, name: "Follow reader")
    bot.save!
    bot.user.ensure_membership_in(@channel)
    get "/api/v1/channels/#{@channel.id}/messages", headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json
    assert_response :success
    root = response.parsed_body["messages"].find { |message| message["id"] == @root.id }
    assert_not root.key?("following")
  end
end
