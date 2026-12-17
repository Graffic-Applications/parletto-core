require "test_helper"

# GET /api/v1/activity: the Activity view on the Mentions page lists the
# reactions others added to your messages (type=reactions), your mentions
# (type=mentions) or both (all), newest first, a page at a time.
class ActivityApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("activity-api-user@example.com", "Ada Author")
    @other = create_user("activity-api-other@example.com", "Rex Reactor")
    @organization = create_organization("Activity Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("activity-room")
    [ @user, @other ].each { |user| user.ensure_membership_in(@channel) }
    log_in_as @user
  end

  def post_in(channel, text, user: @user, **attributes)
    Message.create!(user: user, channel: channel, content: "<div>#{text}</div>", **attributes)
  end

  def react(message, emoji = "👍", user: @other)
    Reaction.create!(message: message, user: user, emoji: emoji)
  end

  def activity(type: nil, before: nil)
    get "/api/v1/activity", params: { type: type, before: before }.compact, as: :json
    assert_response :success
    response.parsed_body
  end

  def reaction_ids
    activity(type: "reactions")["items"].map { |item| item["id"] }
  end

  test "requires login" do
    delete session_path
    get "/api/v1/activity", as: :json
    assert_not_equal 200, response.status
  end

  test "lists reactions by others on your messages with the emoji, reactor, channel and excerpt" do
    mine = post_in(@channel, "Shipping the release today")
    reaction = react(mine, "🎉")

    items = activity(type: "reactions")["items"]
    assert_equal 1, items.length
    item = items.first
    assert_equal "reaction", item["kind"]
    assert_equal reaction.id, item["id"]
    assert_equal "🎉", item["emoji"]
    assert_equal({ "id" => @other.id, "name" => "Rex Reactor" }, item["user"])
    assert_equal mine.id, item["message"]["id"]
    assert_nil item["message"]["thread_root_id"]
    assert_includes item["message"]["content"], "Shipping the release today"
    assert_equal({ "id" => @channel.id, "name" => "activity-room", "kind" => @channel.kind }, item["message"]["channel"])
  end

  test "excludes other people's messages, your own reactions, deleted messages and app messages" do
    mine = post_in(@channel, "Mine")
    counted = react(mine)
    react(mine, "😀", user: @user)
    react(post_in(@channel, "Theirs", user: @other), "👍", user: @user)
    react(post_in(@channel, "Theirs too", user: @other))
    react(post_in(@channel, "Deleted")).message.update_columns(deleted_at: Time.current)
    react(post_in(@channel, "From the deploy app", app_name: "Deploy bot"))

    assert_equal [ counted.id ], reaction_ids
  end

  test "excludes channels you can't see, but keeps archived ones" do
    left = create_channel("activity-left")
    @user.ensure_membership_in(left)
    gone = react(post_in(left, "Before I left"))
    ChannelMembership.where(user: @user, channel: left).delete_all

    deleted = create_channel("activity-deleted")
    @user.ensure_membership_in(deleted)
    react(post_in(deleted, "Deleted channel"))
    deleted.update_columns(deleted_at: Time.current)

    archived = create_channel("activity-archived")
    @user.ensure_membership_in(archived)
    kept = react(post_in(archived, "Archived channel"))
    archived.update_columns(archived_at: Time.current)

    other_org = Organization.create!(name: "Activity Org B")
    OrganizationMembership.create!(user: @user, organization: other_org, role: "member")
    elsewhere = Channel.create!(name: "activity-b", organization: other_org, created_by: @user)
    @user.ensure_membership_in(elsewhere)
    react(post_in(elsewhere, "Other organization"))

    assert_equal [ kept.id ], reaction_ids
    assert_not_includes reaction_ids, gone.id
  end

  test "a bot's reaction counts" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Triage bot")
    bot.save!
    bot.user.ensure_membership_in(@channel)
    reaction = react(post_in(@channel, "Triage this"), "👀", user: bot.user)

    items = activity(type: "reactions")["items"]
    assert_equal [ reaction.id ], items.map { |item| item["id"] }
    assert_equal bot.user.id, items.first["user"]["id"]
  end

  test "all merges mentions and reactions newest first; mentions lists only mentions" do
    base = 1.day.ago.change(usec: 0)
    old_reaction = react(post_in(@channel, "Old"))
    old_reaction.update_columns(created_at: base)
    mentioning = post_in(@channel, "Hey Ada", user: @other)
    mention = Mention.create!(message: mentioning, user: @user)
    mention.update_columns(created_at: base + 1.minute)
    new_reaction = react(post_in(@channel, "New"))
    new_reaction.update_columns(created_at: base + 2.minutes)

    items = activity["items"]
    assert_equal [ [ "reaction", new_reaction.id ], [ "mention", mention.id ], [ "reaction", old_reaction.id ] ],
      items.map { |item| [ item["kind"], item["id"] ] }
    assert_equal({ "id" => @other.id, "name" => "Rex Reactor" }, items.second["user"])

    assert_equal [ [ "mention", mention.id ] ], activity(type: "mentions")["items"].map { |item| [ item["kind"], item["id"] ] }
  end

  test "pages through 70 items of both kinds with a before cursor, ties included" do
    base = 2.days.ago.change(usec: 0)
    expected = []
    35.times do |i|
      # Twenty of each share one timestamp, so the order falls back to kind and id.
      at = i < 20 ? base : base + i.minutes
      reaction = react(post_in(@channel, "Mine #{i}"))
      reaction.update_columns(created_at: at)
      mention = Mention.create!(message: post_in(@channel, "Hi Ada #{i}", user: @other), user: @user)
      mention.update_columns(created_at: at)
      expected << [ at, 1, reaction.id, "reaction" ] << [ at, 0, mention.id, "mention" ]
    end
    expected = expected.sort.reverse.map { |at, _, id, kind| [ kind, id ] }

    first = activity
    assert_equal 50, first["items"].length
    assert first["has_more"]
    second = activity(before: first["next_before"])
    assert_equal 20, second["items"].length
    assert_equal false, second["has_more"]
    assert_nil second["next_before"]

    assert_equal expected, (first["items"] + second["items"]).map { |item| [ item["kind"], item["id"] ] }
  end

  test "pages through reactions alone" do
    message = post_in(@channel, "Popular")
    reactors = 55.times.map do |i|
      user = create_user("activity-reactor-#{i}@example.com", "Reactor #{i}")
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
      react(message, "👍", user: user)
    end

    first = activity(type: "reactions")
    assert_equal 50, first["items"].length
    second = activity(type: "reactions", before: first["next_before"])
    assert_equal reactors.map(&:id).reverse, (first["items"] + second["items"]).map { |item| item["id"] }
  end

  test "rejects an unknown type or a malformed cursor" do
    get "/api/v1/activity", params: { type: "files" }, as: :json
    assert_response :bad_request
    [ "nope", "2026-10-23T10:00:00Z_12", "2026-10-23T10:00:00Z_file_12", "not-a-time_mention_12" ].each do |cursor|
      get "/api/v1/activity", params: { before: cursor }, as: :json
      assert_response :bad_request, cursor
    end
  end
end
