require "test_helper"
require "minitest/mock"

# The thread bell in the message hover bar showed "off" for every
# channel message, as the list never had the viewer's thread state. Root
# messages now carry thread_participation_muted for the viewer (nil: not in
# the thread), and PATCH thread/mute takes the state the bell asked for.
class ThreadBellStateApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("bell-viewer@example.com", "Bell Viewer")
    @other = create_user("bell-other@example.com", "Bell Other")
    @organization = create_organization("Bell Org")
    @channel = create_channel("bell-room")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    [ @user, @other ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }

    @own = post_root(@user, "Mine")
    @unfollowed = post_root(@other, "Theirs")
    @muted = post_root(@other, "Muted")
    ThreadParticipation.create!(user: @user, root_message: @muted, muted: true)
    @reply = ThreadReplyService.create(message: Message.new(content: "<div>A reply</div>"), user: @other,
      channel: @channel, root_message: @own, organization: @organization).message

    log_in_as @user
  end

  def post_root(user, text)
    MessageCreationService.create(params: { content: "<div>#{text}</div>" }, user: user,
      channel: @channel, organization: @organization)
  end

  def by_id(messages)
    messages.index_by { |message| message["id"] }
  end

  def mute(root, **params)
    patch "/api/v1/channels/#{@channel.id}/messages/#{root.id}/thread/mute", params: params, as: :json
  end

  test "the channel messages carry the viewer's thread state on root messages" do
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
    messages = by_id(response.parsed_body["messages"])

    assert_equal false, messages[@own.id]["thread_participation_muted"]
    assert_equal true, messages[@muted.id]["thread_participation_muted"]
    assert messages[@unfollowed.id].key?("thread_participation_muted")
    assert_nil messages[@unfollowed.id]["thread_participation_muted"]
  end

  test "the state is the viewer's own" do
    log_in_as @other
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    messages = by_id(response.parsed_body["messages"])

    assert_equal false, messages[@own.id]["thread_participation_muted"]
    assert_equal false, messages[@unfollowed.id]["thread_participation_muted"]
    assert_equal false, messages[@muted.id]["thread_participation_muted"]
  end

  test "around and after pages and the thread root carry it too" do
    get "/api/v1/channels/#{@channel.id}/messages", params: { around: @muted.id }, as: :json
    assert_equal true, by_id(response.parsed_body["messages"])[@muted.id]["thread_participation_muted"]

    get "/api/v1/channels/#{@channel.id}/messages", params: { after_id: @own.id - 1 }, as: :json
    assert_equal false, by_id(response.parsed_body["messages"])[@own.id]["thread_participation_muted"]

    get "/api/v1/channels/#{@channel.id}/messages/#{@own.id}/thread", as: :json
    body = response.parsed_body
    assert_equal false, body["root_message"]["thread_participation_muted"]
    assert_not body["replies"].first.key?("thread_participation_muted")
  end

  # One for the bell and the counts, one for whether they follow each
  # thread (following, PCORE-858)
  test "a page reads every root's state in two queries" do
    queries = []
    callback = ->(*, payload) { queries << payload[:sql] if payload[:sql].include?("thread_participations") }
    ActiveSupport::Notifications.subscribed(callback, "sql.active_record") do
      get "/api/v1/channels/#{@channel.id}/messages", as: :json
    end

    assert_equal 2, queries.size
  end

  test "a new root reaches each member with their own thread state" do
    payloads = {}
    recorder = ->(user:, payload:) { payloads[user.id] = payload if payload[:message] }
    NotificationBroadcaster.stub(:deliver, recorder) { post_root(@other, "Fresh") }

    assert_equal false, payloads[@other.id][:message][:thread_participation_muted]
    assert payloads[@user.id][:message].key?(:thread_participation_muted)
    assert_nil payloads[@user.id][:message][:thread_participation_muted]
  end

  test "muted: false follows a thread and is safe to repeat" do
    2.times do
      mute(@unfollowed, muted: false)
      assert_response :success
      assert_equal false, response.parsed_body["muted"]
    end
    assert_not ThreadParticipation.find_by!(user: @user, root_message: @unfollowed).muted
  end

  test "muted: true mutes a followed thread and is safe to repeat" do
    2.times do
      mute(@own, muted: true)
      assert_equal true, response.parsed_body["muted"]
    end
    assert ThreadParticipation.find_by!(user: @user, root_message: @own).muted
  end

  test "muted: true on a thread the viewer isn't in keeps it muted" do
    mute(@unfollowed, muted: true)

    assert_equal true, response.parsed_body["muted"]
    assert ThreadParticipation.find_by!(user: @user, root_message: @unfollowed).muted
  end

  test "without muted the call still toggles, and the first one follows" do
    mute(@unfollowed)
    assert_equal false, response.parsed_body["muted"]
    mute(@unfollowed)
    assert_equal true, response.parsed_body["muted"]
  end

  test "muted that isn't a boolean is a 422" do
    mute(@own, muted: "maybe")

    assert_response :unprocessable_entity
    assert_not ThreadParticipation.find_by!(user: @user, root_message: @own).muted
  end
end
