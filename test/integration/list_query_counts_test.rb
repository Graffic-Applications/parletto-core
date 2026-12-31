require "test_helper"

# The list endpoints the large-org perf check found running one query per row
# (PCORE-439). Each test measures a request, adds more rows, and expects the
# same number of queries.
class ListQueryCountsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("query-counts@example.com", "Query Counts")
    @organization = create_organization("Query Counts Org")
    @channel = create_channel("query-counts")
    ChannelMembership.create!(user: @user, channel: @channel)
    log_in_as @user
  end

  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end

  # Cache hits count too: the test's query cache can outlive a request
  def queries_for(path)
    count_queries do
      get path, as: :json
      assert_response :success
    end
  end

  def new_member(i)
    user = create_user("query-counts-#{i}@example.com", "Member #{i}")
    OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    user
  end

  test "the mentions page loads the messages' rich text together" do
    author = new_member(0)
    mention = -> { Mention.create!(message: Message.create!(user: author, channel: @channel, content: "<div>Hey <b>you</b></div>"), user: @user) }
    2.times { mention.call }
    few = queries_for("/api/v1/mentions")

    4.times { mention.call }
    assert_equal few, queries_for("/api/v1/mentions")
    assert_equal 6, response.parsed_body["mentions"].size
    assert_includes response.parsed_body["mentions"].first["message"]["content"], "<b>you</b>"
  end

  test "opening a channel with its messages loads their rich text together" do
    2.times { |i| Message.create!(user: @user, channel: @channel, content: "<div>Message <i>#{i}</i></div>") }
    few = queries_for("/api/v1/channels/#{@channel.id}?include=messages")

    4.times { |i| Message.create!(user: @user, channel: @channel, content: "<div>Message <i>#{i + 2}</i></div>") }
    assert_equal few, queries_for("/api/v1/channels/#{@channel.id}?include=messages")
    messages = response.parsed_body["messages"]
    assert_equal 6, messages.size
    assert_includes messages.last["content"], "<i>5</i>"
  end

  test "a page of messages loads its threads' repliers together" do
    repliers = Array.new(3) { |i| new_member(i).tap { |m| ChannelMembership.create!(user: m, channel: @channel) } }
    add_thread = -> {
      root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
      repliers.each { |m| Message.create!(user: m, channel: @channel, thread_root: root, content: "<div>Reply</div>") }
      root
    }
    add_thread.call
    path = "/api/v1/channels/#{@channel.id}/messages"
    few = queries_for(path)

    4.times { add_thread.call }
    assert_equal few, queries_for(path)
    roots = response.parsed_body["messages"]
    assert_equal 5, roots.size
    assert_equal repliers.reverse.map(&:id), roots.last["repliers"].map { |r| r["id"] }
  end

  test "the channel browser counts members in one query" do
    members = Array.new(3) { |i| new_member(i) }
    add_channel = ->(i) {
      channel = create_channel("browse-#{i}")
      members.first(i % 4).each { |m| ChannelMembership.create!(user: m, channel: channel) }
      channel
    }
    2.times { |i| add_channel.call(i) }
    few = queries_for("/api/v1/channels/search?q=browse")

    channels = Array.new(4) { |i| add_channel.call(i + 2) }
    assert_equal few, queries_for("/api/v1/channels/search?q=browse")
    counts = response.parsed_body["channels"].to_h { |c| [ c["name"], c["member_count"] ] }
    assert_equal 6, counts.size
    channels.each { |c| assert_equal c.channel_memberships.count, counts[c.name], c.name }
  end

  test "the DM list names DMs from the preloaded users" do
    add_dm = ->(i, others) {
      dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm, name: "dm-query-counts-#{i}")
      ([ @user ] + others).each { |u| ChannelMembership.create!(user: u, channel: dm, starred_at: (Time.current if u == @user)) }
      dm
    }
    people = Array.new(5) { |i| new_member(i) }
    add_dm.call(0, [ people[0] ])
    add_dm.call(1, people.first(2))
    few = queries_for("/api/v1/channels/direct_messages")

    add_dm.call(2, [ people[2] ])
    group = add_dm.call(3, people.first(4))
    add_dm.call(4, people.last(3))
    assert_equal few, queries_for("/api/v1/channels/direct_messages")

    dms = response.parsed_body["channels"].index_by { |c| c["id"] }
    assert_equal 5, dms.size
    assert_equal "Member 0, Member 1, Member 2, …", dms[group.id]["name"]
    assert_equal people.first(4).map(&:id), dms[group.id]["dm_user_ids"]
    # The channel page's header and composer show from these while it loads
    assert_equal people.first(4).sort_by(&:name).map { |p| { "id" => p.id, "name" => p.name, "bot" => false } },
      dms[group.id]["members"]
    assert_equal false, dms[group.id]["system_dm"]
    assert_includes dms.values.map { |c| c["name"] }, "Member 2"
  end
end
