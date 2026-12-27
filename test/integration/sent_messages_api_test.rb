require "test_helper"

# GET /api/v1/messages/sent: the current user's own messages in the
# current organization, newest first, 30 a page (PCORE-816). The Drafts
# page's Sent tab.
class SentMessagesApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("sent-api-me@example.com", "Sent Me")
    @other = create_user("sent-api-other@example.com", "Sent Other")
    @organization = create_organization("Sent Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("sent-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def post_message(text, user: @user, channel: @channel, **attributes)
    Message.create!(user: user, channel: channel, content: "<div>#{text}</div>", **attributes)
  end

  def list(params = {}, headers: {})
    get "/api/v1/messages/sent", params: params, headers: headers, as: :json
  end

  def excerpts
    response.parsed_body["messages"].map { |m| m["excerpt"] }
  end

  test "lists the user's messages in channels, DMs and threads, newest first, with the channel" do
    dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm)
    @created_objects << dm
    ChannelMembership.create!(user: @user, channel: dm)
    ChannelMembership.create!(user: @other, channel: dm)
    root = post_message("Root", user: @other)
    post_message("In the channel")
    post_message("To Other", channel: dm)
    reply = post_message("A reply", thread_root: root)

    list

    assert_response :success
    rows = response.parsed_body["messages"]
    assert_equal [ "A reply", "To Other", "In the channel" ], rows.map { |m| m["excerpt"] }
    assert_equal [ reply.id, root.id, @channel.id, "sent-api-room", "public_channel" ],
      [ rows[0]["id"], rows[0]["thread_root_id"], *rows[0]["channel"].values_at("id", "name", "kind") ]
    assert_equal [ "Sent Other", "direct_message" ], rows[1]["channel"].values_at("name", "kind")
    assert_nil rows[2]["thread_root_id"]
    assert_equal false, response.parsed_body["has_more"]
    assert_nil response.parsed_body["next_before"]
  end

  test "leaves out other users', deleted, system, webhook, left, private and other organizations' messages" do
    post_message("Mine")
    post_message("Theirs", user: @other)
    post_message("Deleted", deleted_at: Time.current)
    post_message("Joined", kind: Message::SYSTEM_JOIN_KIND)
    post_message("From a webhook", app_name: "CI")

    left = create_channel("sent-api-left")
    ChannelMembership.create!(user: @user, channel: left)
    post_message("In a channel I left", channel: left)
    ChannelMembership.where(user: @user, channel: left).delete_all

    # Never a member: a private channel where a message carries the user's id
    # (an old membership, an import)
    private_channel = Channel.create!(name: "sent-api-private", organization: @organization, created_by: @other, kind: :private_channel)
    @created_objects << private_channel
    ChannelMembership.create!(user: @other, channel: private_channel)
    post_message("In a private channel", channel: private_channel)

    gone = create_channel("sent-api-deleted-channel")
    ChannelMembership.create!(user: @user, channel: gone)
    post_message("In a deleted channel", channel: gone)
    gone.update_column(:deleted_at, Time.current)

    elsewhere_org = Organization.create!(name: "Sent Api Elsewhere")
    @created_objects << elsewhere_org
    OrganizationMembership.create!(user: @user, organization: elsewhere_org, role: "member")
    elsewhere = Channel.create!(name: "sent-api-elsewhere", organization: elsewhere_org, created_by: @user)
    @created_objects << elsewhere
    ChannelMembership.create!(user: @user, channel: elsewhere)
    post_message("Other org", channel: elsewhere)

    list

    assert_response :success
    assert_equal [ "Mine" ], excerpts

    log_in_as @other
    list
    assert_equal [ "Theirs" ], excerpts

    # The other organization's list has only its own
    log_in_as @user
    list(headers: { "X-Parletto-Organization-Id" => elsewhere_org.id.to_s })
    assert_equal [ "Other org" ], excerpts
  end

  test "keeps archived channels, as search does" do
    post_message("Before archiving")
    @channel.update_column(:archived_at, Time.current)

    list

    assert_equal [ "Before archiving" ], excerpts
  end

  test "pages through 30 at a time with next_before" do
    messages = 65.times.map { |i| post_message("Message #{i}") }
    newest_first = messages.reverse.map(&:id)

    list
    first = response.parsed_body
    assert_equal newest_first.first(30), first["messages"].map { |m| m["id"] }
    assert first["has_more"]

    list({ before: first["next_before"] })
    second = response.parsed_body
    assert_equal newest_first[30, 30], second["messages"].map { |m| m["id"] }

    list({ before: second["next_before"] })
    third = response.parsed_body
    assert_equal newest_first[60, 5], third["messages"].map { |m| m["id"] }
    assert_equal false, third["has_more"]
    assert_nil third["next_before"]
  end

  test "a cursor that isn't an id is a 400" do
    list({ before: "2026-01-01" })
    assert_response :bad_request
  end

  test "the excerpt is the plain text, cut short" do
    post_message("Hello <strong>there</strong> " + ("word " * 60))

    list

    excerpt = excerpts.sole
    assert excerpt.start_with?("Hello there word")
    assert_operator excerpt.length, :<=, Api::V1::SentMessagesController::EXCERPT_LENGTH
  end

  test "takes the same number of queries for a page of one or of many channels and DMs" do
    post_message("One")
    one = count_queries { list }

    10.times do |i|
      channel = create_channel("sent-api-many-#{i}")
      ChannelMembership.create!(user: @user, channel: channel)
      post_message("Many #{i}", channel: channel)
      dm = Channel.create!(organization: @organization, created_by: @user, kind: :dm)
      @created_objects << dm
      ChannelMembership.create!(user: @user, channel: dm)
      ChannelMembership.create!(user: @other, channel: dm)
      2.times { |j| post_message("DM #{i} #{j}", channel: dm) }
    end
    many = count_queries { list }

    assert_equal 30, response.parsed_body["messages"].size
    assert_operator many, :<=, one + 2, "the DMs' members in one go (memberships, users), none per row"
  end

  test "needs a login" do
    delete session_path
    list
    assert_response :unauthorized
  end

  test "a bot lists its own messages, not archived channels'" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Sent bot")
    bot.save!
    bot.user.ensure_membership_in(@channel)
    archived = create_channel("sent-api-archived")
    bot.user.ensure_membership_in(archived)
    post_message("From the bot", user: bot.user)
    post_message("Archived", user: bot.user, channel: archived)
    archived.update_column(:archived_at, Time.current)
    post_message("From me")

    get "/api/v1/messages/sent", headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json

    assert_response :success
    assert_equal [ "From the bot" ], excerpts
  end

  # Cache hits too: the test query cache outlives a request
  def count_queries(&block)
    count = 0
    counter = ->(*, payload) { count += 1 unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &block)
    count
  end
end
