require "test_helper"

# PCORE-235: GET /api/v1/unreads lists, per channel or DM of the current
# organization with unread, the unread messages after the user's read point.
# Only channels the user is a member of, muted ones left out, up to 20
# messages a group with the number of the others.
class UnreadsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("unreads-api-me@example.com", "Unreads Me")
    @other = create_user("unreads-api-other@example.com", "Unreads Other")
    @organization = create_organization("Unreads Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @alpha = joined_channel("unreads-alpha")
    @beta = joined_channel("unreads-beta")
    log_in_as @user
  end

  def joined_channel(name, read_at: 1.hour.ago)
    channel = create_channel(name)
    ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: read_at, unread_count: 0)
    ChannelMembership.find_or_create_by!(user: @other, channel: channel)
    channel
  end

  def post_in(channel, text, user: @other, at: Time.current, thread_root: nil, also_in_channel: false)
    travel_to(at) do
      Message.create!(user: user, channel: channel, thread_root: thread_root, also_in_channel: also_in_channel,
                      content: "<div>#{text}</div>")
    end
  end

  def groups
    get "/api/v1/unreads", as: :json
    assert_response :success
    response.parsed_body["groups"]
  end

  def group_for(channel)
    groups.find { |group| group["id"] == channel.id }
  end

  test "lists the unread messages after the read point, oldest first, without own messages or replies" do
    post_in(@alpha, "Already read", at: 2.hours.ago)
    first = post_in(@alpha, "First unread", at: 30.minutes.ago)
    post_in(@alpha, "Mine", user: @user, at: 20.minutes.ago)
    post_in(@alpha, "A reply", thread_root: first, at: 15.minutes.ago)
    post_in(@alpha, "Second unread", at: 10.minutes.ago)
    post_in(@alpha, "Deleted", at: 5.minutes.ago).update!(deleted_at: Time.current)

    group = group_for(@alpha)

    assert_equal "unreads-alpha", group["name"]
    assert_equal "public_channel", group["kind"]
    assert_equal [ "First unread", "Second unread" ], group["messages"].map { |m| m["excerpt"] }
    assert_equal "Unreads Other", group["messages"].first.dig("user", "name")
    assert_equal 0, group["more_count"]
    assert_nil group_for(@beta), "a channel without unread has no group"
  end

  test "a reply also sent to the channel is listed, with its thread" do
    root = post_in(@alpha, "Root", at: 2.hours.ago)
    reply = post_in(@alpha, "Also here", thread_root: root, also_in_channel: true, at: 10.minutes.ago)

    message = group_for(@alpha)["messages"].sole

    assert_equal [ reply.id, root.id, "Also here" ], message.values_at("id", "thread_root_id", "excerpt")
  end

  test "only channels the user is a member of in the current organization" do
    hidden = create_channel("unreads-hidden")
    ChannelMembership.find_or_create_by!(user: @other, channel: hidden)
    post_in(hidden, "Not for you")

    elsewhere = Organization.create!(name: "Unreads Elsewhere")
    @created_objects << elsewhere
    OrganizationMembership.create!(user: @user, organization: elsewhere, role: "owner")
    OrganizationMembership.create!(user: @other, organization: elsewhere, role: "member")
    away = Channel.create!(name: "unreads-away", organization: elsewhere, created_by: @other)
    ChannelMembership.find_or_create_by!(user: @user, channel: away).update!(last_read_at: 1.hour.ago)
    ChannelMembership.find_or_create_by!(user: @other, channel: away)
    post_in(away, "Other organization")

    post_in(@alpha, "Visible")

    assert_equal [ @alpha.id ], groups.map { |g| g["id"] }
  end

  test "muted channels are left out, Only mentions channels are included" do
    post_in(@alpha, "In a muted channel")
    post_in(@beta, "In an Only mentions channel")
    @alpha.channel_memberships.find_by!(user: @user).update!(notification_level: "muted", unread_count: 1)
    @beta.channel_memberships.find_by!(user: @user).update!(notification_level: "mentions")

    assert_equal [ @beta.id ], groups.map { |g| g["id"] }
  end

  test "caps a group at 20 messages and says how many more there are" do
    25.times { |i| post_in(@alpha, "Message #{i}", at: (50 - i).minutes.ago) }

    group = group_for(@alpha)

    assert_equal 20, group["messages"].size
    assert_equal "Message 0", group["messages"].first["excerpt"]
    assert_equal "Message 19", group["messages"].last["excerpt"]
    assert_equal 5, group["more_count"]
  end

  test "starred first, then the newest message first, and DMs are named after the other person" do
    gamma = joined_channel("unreads-gamma")
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @created_objects << dm
    dm.channel_memberships.find_by!(user: @user).update!(last_read_at: 1.hour.ago)

    post_in(gamma, "Oldest", at: 40.minutes.ago)
    post_in(@alpha, "Middle", at: 30.minutes.ago)
    post_in(dm, "Newest", at: 20.minutes.ago)
    gamma.channel_memberships.find_by!(user: @user).update!(starred_at: Time.current)

    body = groups
    assert_equal [ gamma.id, dm.id, @alpha.id ], body.map { |g| g["id"] }
    assert_equal [ true, false, false ], body.map { |g| g["starred"] }
    assert_equal [ "direct_message", "Unreads Other" ], body[1].values_at("kind", "name")
  end

  test "no N+1: the number of queries does not grow with the groups" do
    post_in(@alpha, "One")
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] unless payload[:name].in?([ "SCHEMA", "TRANSACTION" ]) || payload[:cached] }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") do
      get "/api/v1/unreads", as: :json
      few = queries.size
      assert_operator few, :>, 0

      4.times { |i| post_in(joined_channel("unreads-more-#{i}"), "More #{i}") }
      queries.clear
      get "/api/v1/unreads", as: :json

      assert_equal 5, response.parsed_body["groups"].size
      assert_equal few, queries.size
    end
  end

  test "requires login" do
    delete session_path
    get "/api/v1/unreads", as: :json
    assert_response :unauthorized
  end
end
