require "test_helper"

# A forward's card shows only to a member of the original's channel. A page
# checks that for all its forwards with one query, not one per forward
# (PCORE-455), and a forward of a channel the viewer isn't in still hides
# the original. Each endpoint that presents a page of messages is checked.
class ForwardCardReadabilityQueriesTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("forward-queries-me@example.com", "Forward Queries Me")
    @other = create_user("forward-queries-other@example.com", "Forward Queries Other")
    @organization = create_organization("Forward Queries Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @inbox = create_channel("forward-queries-inbox")
    # Five channels to forward from, so no forward's check is a cache hit
    @sources = 5.times.map { |i| create_channel("forward-queries-source-#{i}") }
    @secret = Channel.create!(name: "forward-queries-secret", organization: @organization, created_by: @other, kind: :private_channel)
    @created_objects << @secret
    [ @inbox, *@sources ].each { |channel| [ @user, @other ].each { |user| user.ensure_membership_in(channel) } }
    @other.ensure_membership_in(@secret)
  end

  def originals(channels, author: @other)
    channels.map { |channel| Message.create!(user: author, channel: channel, content: "<div>Original in #{channel.name}</div>") }
  end

  def forward(originals, into:, author: @other)
    originals.each { |original| Message.create!(user: author, channel: into, forwarded_message: original, content: "") }
  end

  # Every query, cache hits too: the test's query cache outlives a request
  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end

  # Queries for a page with one forward, then with five, one of them of a
  # channel the viewer isn't in; the block makes the request. A first request
  # does one-off writes (a bot's last use), so one runs before either count.
  def assert_same_queries_for_one_and_five_forwards(into:, author: @other, &request)
    request.call
    first, *rest = originals(@sources.first(4) + [ @secret ], author: @other)
    forward([ first ], into: into, author: author)
    one = count_queries(&request)
    forward(rest, into: into, author: author)
    five = count_queries(&request)

    assert_equal one, five, "1 forward ran #{one} queries, 5 ran #{five}"
  end

  # Readable and unreadable cards on the page the block requests, by excerpt
  def assert_cards_follow_membership(into:, author: @other, key: "messages", &request)
    readable, unreadable = originals([ @sources.first, @secret ])
    forward([ readable, unreadable ], into: into, author: author)
    request.call
    assert_response :success

    cards = response.parsed_body[key].filter_map { |message| message["forwarded"] }
    assert_equal 2, cards.size
    shown = cards.find { |card| card["available"] }
    assert_equal readable.id, shown["id"]
    assert_equal "Original in forward-queries-source-0", shown["excerpt"]
    assert_equal({ "available" => false }, cards.find { |card| !card["available"] })
  end

  def bot_with_memberships
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Forward queries bot")
    bot.save!
    [ @inbox, *@sources ].each { |channel| bot.user.ensure_membership_in(channel) }
    bot
  end

  def bot_events(bot, after_id)
    get "/api/v1/bot/events", params: { after_id: after_id }, headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json
  end

  def existing_dm
    third = create_user("forward-queries-third@example.com", "Forward Queries Third")
    OrganizationMembership.create!(user: third, organization: @organization, role: "member")
    dm = Channel.find_or_create_dm([ @user.id, third.id ], @organization)
    @created_objects << dm
    [ dm, third ]
  end

  test "a channel's messages check 1 and 5 forwards with the same queries" do
    log_in_as @user
    assert_same_queries_for_one_and_five_forwards(into: @inbox) do
      get "/api/v1/channels/#{@inbox.id}/messages", as: :json
      assert_response :success
    end
  end

  test "opening a channel checks 1 and 5 forwards with the same queries" do
    log_in_as @user
    assert_same_queries_for_one_and_five_forwards(into: @inbox) do
      get "/api/v1/channels/#{@inbox.id}", params: { include: "messages" }, as: :json
      assert_response :success
    end
  end

  test "an existing DM's messages check 1 and 5 forwards with the same queries" do
    dm, third = existing_dm
    log_in_as @user
    assert_same_queries_for_one_and_five_forwards(into: dm, author: @user) do
      get "/api/v1/channels/check_existing_dm", params: { member_ids: [ third.id ] }, as: :json
      assert_response :success
    end
  end

  test "a bot's events check 1 and 5 forwards with the same queries" do
    bot = bot_with_memberships
    # The originals are events too; only the forwards come after this
    after_id = Message.maximum(:id).to_i + 5
    assert_same_queries_for_one_and_five_forwards(into: @inbox) do
      bot_events(bot, after_id)
      assert_response :success
    end
  end

  test "a channel's messages hide a forward of a channel the viewer isn't in" do
    log_in_as @user
    assert_cards_follow_membership(into: @inbox) { get "/api/v1/channels/#{@inbox.id}/messages", as: :json }
  end

  test "opening a channel hides a forward of a channel the viewer isn't in" do
    log_in_as @user
    assert_cards_follow_membership(into: @inbox) { get "/api/v1/channels/#{@inbox.id}", params: { include: "messages" }, as: :json }
  end

  test "an existing DM's messages hide a forward of a channel the viewer isn't in" do
    dm, third = existing_dm
    log_in_as @user
    assert_cards_follow_membership(into: dm, author: @user) do
      get "/api/v1/channels/check_existing_dm", params: { member_ids: [ third.id ] }, as: :json
    end
  end

  test "a bot's events hide a forward of a channel the bot isn't in" do
    bot = bot_with_memberships
    assert_cards_follow_membership(into: @inbox, key: "events") { bot_events(bot, 0) }
  end

  test "a thread's replies hide a forward of a channel the viewer isn't in" do
    root = Message.create!(user: @other, channel: @inbox, content: "<div>Root</div>")
    readable, unreadable = originals([ @sources.first, @secret ])
    [ readable, unreadable ].each do |original|
      Message.create!(user: @other, channel: @inbox, thread_root: root, forwarded_message: original, content: "")
    end
    log_in_as @user

    get "/api/v1/channels/#{@inbox.id}/messages/#{root.id}/thread", as: :json

    assert_response :success
    cards = response.parsed_body["replies"].filter_map { |message| message["forwarded"] }
    assert_equal [ true, false ], cards.map { |card| card["available"] }
    assert_equal readable.id, cards.first["id"]
  end
end
