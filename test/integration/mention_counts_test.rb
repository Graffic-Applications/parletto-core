require "test_helper"

# As in Slack, a channel's sidebar number is its unread messages
# that mention the user, plain unreads only make it bold; a DM keeps its
# unread count. The unread_counts cable message carries both: mention_counts
# per channel and organization_mention_counts (mentions plus DM unreads) for
# the org rail, next to the unread counts.
class MentionCountsTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

  def setup
    @created_objects = []
    @user = create_user("mention-counts-me@example.com", "Mention Me")
    @other = create_user("mention-counts-other@example.com", "Mention Other")
    @organization = create_organization("Mention Counts Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @general = joined_channel("mention-general")
    log_in_as @user
  end

  def joined_channel(name)
    channel = create_channel(name)
    ChannelMembership.find_or_create_by!(user: @user, channel: channel).update!(last_read_at: 1.hour.ago, unread_count: 0)
    ChannelMembership.find_or_create_by!(user: @other, channel: channel)
    channel
  end

  def post_in(channel, text, user: @other)
    MessageCreationService.create(params: { content: "<div>#{text}</div>" }, user: user,
      channel: channel, organization: @organization.reload)
  end

  def reply(root, text, user: @other, also_in_channel: false)
    ThreadReplyService.create(message: Message.new(content: "<div>#{text}</div>", also_in_channel: also_in_channel),
      user: user, channel: root.channel, root_message: root, organization: @organization).message
  end

  def mentioning_me(text)
    "#{text} <span>@#{@user.name}</span>"
  end

  def payload
    @user.unread_counts_payload
  end

  def membership(channel)
    channel.channel_memberships.find_by!(user: @user)
  end

  test "one mention among plain unreads: 3 unread, 1 mention, on the channel and the organization" do
    post_in(@general, mentioning_me("please sign off"))
    post_in(@general, "Plain one")
    post_in(@general, "Plain two")

    assert_equal 3, payload[:counts][@general.id]
    assert_equal 1, payload[:mention_counts][@general.id]
    assert_equal 3, payload[:organization_counts][@organization.id]
    assert_equal 1, payload[:organization_mention_counts][@organization.id]
  end

  test "plain unreads alone have no mention count" do
    post_in(@general, "Plain one")

    assert_equal 1, payload[:counts][@general.id]
    assert_equal 0, payload[:mention_counts][@general.id]
    assert_equal 0, payload[:organization_mention_counts][@organization.id]
  end

  test "a reply only in its thread that mentions the user counts, and reading the thread takes it off" do
    root = post_in(@general, "Question")
    membership(@general).mark_as_read!
    reply(root, "Plain answer")
    reply(root, mentioning_me("look"))

    assert_equal 1, payload[:counts][@general.id]
    assert_equal 1, payload[:mention_counts][@general.id]

    post "/api/v1/channels/#{@general.id}/messages/#{root.id}/mark_read", as: :json
    assert_response :success

    assert_equal 0, payload[:mention_counts][@general.id]
  end

  # The mention makes them follow the thread, and the participation it
  # gets them counts it on the badge as on the Threads page (PCORE-484)
  test "a thread's first reply that mentions the user counts on the badge" do
    root = post_in(@general, "Question")
    membership(@general).mark_as_read!
    reply(root, mentioning_me("look"))

    participation = ThreadParticipation.find_by!(user: @user, root_message: root)
    assert_equal [ 1, false ], [ participation.unread_count, participation.muted ]
    assert_equal 1, payload[:counts][@general.id]
    assert_equal 1, payload[:mention_counts][@general.id]
  end

  test "a reply also sent to the channel that mentions the user counts once" do
    root = post_in(@general, "Question")
    membership(@general).mark_as_read!
    reply(root, mentioning_me("look"), also_in_channel: true)

    assert_equal 1, payload[:counts][@general.id]
    assert_equal 1, payload[:mention_counts][@general.id]
  end

  test "opening the channel clears the mention count with the unread count" do
    post_in(@general, mentioning_me("hello"))
    root = post_in(@general, "Question")
    reply(root, mentioning_me("look"))
    assert_equal 2, payload[:mention_counts][@general.id]

    membership(@general).mark_as_read!

    assert_equal 0, payload[:counts][@general.id]
    assert_equal 0, payload[:mention_counts][@general.id]
  end

  test "mentions before the read point and deleted ones are not counted" do
    read = post_in(@general, mentioning_me("old"))
    membership(@general).mark_as_read!
    travel 1.second
    post_in(@general, mentioning_me("deleted")).update!(deleted_at: Time.current)
    post_in(@general, "Plain")

    assert_equal 0, payload[:mention_counts][@general.id]

    # Mark unread from the old mention: it is unread again
    membership(@general).mark_unread_from!(read)
    assert_equal 1, payload[:mention_counts][@general.id]
  end

  test "a DM keeps its unread count, which is on the organization's mention total" do
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @created_objects << dm
    membership(dm).update!(last_read_at: 1.hour.ago, unread_count: 0)
    post_in(dm, "Hi there")
    post_in(dm, "Are you around?")
    post_in(@general, mentioning_me("hello"))

    assert_equal 2, payload[:counts][dm.id]
    assert_not payload[:mention_counts].key?(dm.id)
    assert_equal 3, payload[:organization_mention_counts][@organization.id]
  end

  test "a muted channel is left out" do
    membership(@general).update!(notification_level: "muted")
    post_in(@general, mentioning_me("hello"))

    assert_not payload[:mention_counts].key?(@general.id)
    assert_equal 0, payload[:organization_mention_counts][@organization.id].to_i
  end

  test "a new mention sends the mention count over the cable, a plain post does not raise it" do
    post_in(@general, "Plain")
    assert_equal 0, unread_counts_sent.last.dig("mention_counts", @general.id.to_s)

    post_in(@general, mentioning_me("hello"))
    sent = unread_counts_sent.last
    assert_equal 2, sent.dig("counts", @general.id.to_s)
    assert_equal 1, sent.dig("mention_counts", @general.id.to_s)
    assert_equal 1, sent.dig("organization_mention_counts", @organization.id.to_s)
  end

  test "a thread reply that mentions the user sends the mention count over the cable" do
    root = post_in(@general, "Question")
    membership(@general).mark_as_read!
    reply(root, mentioning_me("look"))

    assert_equal 1, unread_counts_sent.last.dig("mention_counts", @general.id.to_s)
  end

  test "the counts are a fixed number of queries, however many channels have unread mentions" do
    reply(post_in(@general, mentioning_me("hello")), mentioning_me("look"))
    few = count_queries { payload }
    assert_equal 3, few, "memberships, mentions, thread read points"

    3.times do |i|
      channel = joined_channel("mention-more-#{i}")
      root = post_in(channel, mentioning_me("hello"))
      reply(root, mentioning_me("look"))
    end

    assert_equal 4, payload[:mention_counts].values.count(&:positive?)
    assert_equal few, count_queries { payload }
  end

  test "nothing unread runs no mention query" do
    queries = []
    counter = ->(*, data) { queries << data[:sql] unless data[:name].in?([ "SCHEMA", "TRANSACTION" ]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { payload }

    assert_equal 1, queries.size, queries.join("\n")
  end

  private

  def unread_counts_sent
    broadcasts(NotificationsChannel.broadcasting_for(@user)).map { |data| JSON.parse(data) }
      .select { |data| data["type"] == "unread_counts" }
  end

  # Counts query-cache hits too, as the Threads query-count tests do
  def count_queries
    queries = []
    counter = ->(*, data) { queries << data[:sql] unless data[:name].in?([ "SCHEMA", "TRANSACTION" ]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    queries.size
  end
end
