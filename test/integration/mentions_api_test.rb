require "test_helper"

class MentionsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("mentions-api-user@example.com", "Mention Target")
    @other = create_user("mentions-api-other@example.com", "Mention Author")
    @organization = create_organization("Mentions Org A")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("mentions-a")
    ChannelMembership.create!(user: @user, channel: @channel)
    log_in_as @user

    @org_b = Organization.create!(name: "Mentions Org B")
    OrganizationMembership.create!(user: @user, organization: @org_b, role: "member")
    @channel_b = Channel.create!(name: "mentions-b", organization: @org_b, created_by: @user)
    ChannelMembership.create!(user: @user, channel: @channel_b)
  end

  def mention_in(channel, text)
    message = Message.create!(user: @other, channel: channel, content: "<div>#{text}</div>")
    Mention.create!(message: message, user: @user)
    message
  end

  def mentioned_message_ids
    get "/api/v1/mentions", as: :json
    assert_response :success
    response.parsed_body["mentions"].map { |m| m["message_id"] }
  end

  test "requires login" do
    delete session_path
    get "/api/v1/mentions", as: :json
    assert_not_equal 200, response.status
  end

  test "lists only mentions from the current organization" do
    in_a = mention_in(@channel, "Hey Mention Target, from A")
    in_b = mention_in(@channel_b, "Hey Mention Target, from B")

    assert_equal [ in_a.id ], mentioned_message_ids

    get organization_organization_root_path(@org_b)
    assert_equal [ in_b.id ], mentioned_message_ids
  end

  test "hides mentions from deleted messages and from channels left, archived or deleted" do
    visible = mention_in(@channel, "Still here")
    mention_in(@channel, "Gone").update_columns(deleted_at: Time.current)
    mention_in(create_channel("mentions-left"), "Not a member")

    archived = create_channel("mentions-archived")
    ChannelMembership.create!(user: @user, channel: archived)
    mention_in(archived, "Archived")
    archived.update_columns(archived_at: Time.current)

    removed = create_channel("mentions-removed")
    ChannelMembership.create!(user: @user, channel: removed)
    mention_in(removed, "Deleted channel")
    removed.update_columns(deleted_at: Time.current)

    assert_equal [ visible.id ], mentioned_message_ids
  end

  def mentions_page(before: nil)
    get "/api/v1/mentions", params: before ? { before: before } : {}, as: :json
    assert_response :success
    response.parsed_body
  end

  test "pages through 60 mentions with a before cursor, newest first" do
    base = 2.days.ago.change(usec: 0)
    # Twenty share one timestamp, so the order has to fall back to the id.
    messages = 60.times.map do |i|
      message = mention_in(@channel, "Mention #{i}")
      Mention.find_by!(message: message, user: @user)
        .update_columns(created_at: i < 20 ? base : base + i.minutes)
      message
    end
    expected = messages.map { |m| Mention.find_by!(message: m, user: @user) }
      .sort_by { |m| [ m.created_at, m.id ] }.reverse.map(&:message_id)

    # Another user's mentions in the same channel never show up.
    stranger = create_user("mentions-api-stranger@example.com", "Stranger")
    ChannelMembership.create!(user: stranger, channel: @channel)
    5.times { |i| Mention.create!(message: messages[i], user: stranger) }

    first = mentions_page
    assert_equal 50, first["mentions"].length
    assert first["has_more"]
    assert first["next_before"].present?

    second = mentions_page(before: first["next_before"])
    assert_equal 10, second["mentions"].length
    assert_equal false, second["has_more"]
    assert_nil second["next_before"]

    all = (first["mentions"] + second["mentions"])
    assert_equal expected, all.map { |m| m["message_id"] }
    assert_equal all.map { |m| m["id"] }.uniq, all.map { |m| m["id"] }
    assert_equal [ @user.id ], all.map { |m| m["user_id"] }.uniq
  end

  test "a short list says there is nothing more" do
    mention_in(@channel, "Only one")
    body = mentions_page
    assert_equal 1, body["mentions"].length
    assert_equal false, body["has_more"]
    assert_nil body["next_before"]
  end

  test "the before cursor keeps the existing scoping" do
    old = mention_in(@channel, "Old in A")
    mention_in(@channel_b, "Old in B")
    mention_in(@channel, "Old but deleted").update_columns(deleted_at: Time.current)
    Mention.where(user: @user).update_all(created_at: 1.day.ago)
    newest = mention_in(@channel, "New in A")
    newest_mention = Mention.find_by!(message: newest)
    cursor = "#{newest_mention.created_at.utc.iso8601(6)}_#{newest_mention.id}"

    assert_equal [ old.id ], mentions_page(before: cursor)["mentions"].map { |m| m["message_id"] }
  end

  test "rejects a malformed cursor" do
    [ "nope", "2026-10-23T10:00:00Z", "2026-10-23T10:00:00Z_abc", "not-a-time_12" ].each do |cursor|
      get "/api/v1/mentions", params: { before: cursor }, as: :json
      assert_response :bad_request, cursor
    end
  end
end
