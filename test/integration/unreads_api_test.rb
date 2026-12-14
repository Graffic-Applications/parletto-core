require "test_helper"

# GET /api/v1/unreads lists, per channel or DM of the current
# organization with unread, the unread messages after the user's read point.
# Only channels the user is a member of, muted ones left out, up to 20
# messages a group with the number of the others.
class UnreadsApiTest < ActionDispatch::IntegrationTest
  include ActionCable::TestHelper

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

  # A reply only in its thread leaves the channel badge alone, as in
  # Slack: it is on the thread badge and the Threads page. One that mentions
  # the user bumps the badge (ThreadReplyService), so the page lists it too
  def reply_in_thread(root, text, user: @other)
    ThreadReplyService.create(message: Message.new(content: "<div>#{text}</div>"), user: user,
                              channel: root.channel, root_message: root, organization: @organization).message
  end

  def mentioning_me(text)
    "#{text} <span>@#{@user.name}</span>"
  end

  def badge(channel)
    channel.channel_memberships.find_by!(user: @user).unread_count
  end

  def thread_badge(root)
    ThreadParticipation.find_by!(user: @user, root_message: root).unread_count
  end

  # Roots posted before the read point still went through UnreadTracker
  def roots_read(channel)
    channel.channel_memberships.find_by!(user: @user).update!(unread_count: 0)
  end

  test "a reply in the user's thread is on its thread badge only, and not listed" do
    root = post_in(@alpha, "My question", user: @user, at: 2.hours.ago)
    reply_in_thread(root, "An answer")

    assert_equal [ 0, 1 ], [ badge(@alpha), thread_badge(root) ]
    assert_nil group_for(@alpha)
  end

  test "a reply after one of the user's own replies is on its thread badge only, and reading the thread clears it" do
    root = post_in(@alpha, "Their question", at: 2.hours.ago)
    roots_read(@alpha)
    reply_in_thread(root, "Mine too", user: @user)
    reply_in_thread(root, "Thanks")

    assert_equal [ 0, 1 ], [ badge(@alpha), thread_badge(root) ]
    assert_nil group_for(@alpha)

    post "/api/v1/channels/#{@alpha.id}/messages/#{root.id}/mark_read", as: :json
    assert_response :success
    assert_equal [ 0, 0 ], [ badge(@alpha), thread_badge(root) ]
  end

  test "reading the channel leaves the thread badge alone" do
    root = post_in(@alpha, "Their question", at: 2.hours.ago)
    reply_in_thread(root, "Mine too", user: @user)
    reply_in_thread(root, "Thanks")

    # What the cable mark_as_read does when the channel is opened
    @alpha.channel_memberships.find_by!(user: @user).mark_as_read!

    assert_equal [ 0, 1 ], [ badge(@alpha), thread_badge(root) ]
  end

  test "a reply that mentions the user is on the badge and listed, linking to its thread" do
    root = post_in(@alpha, "My question", user: @user, at: 2.hours.ago)
    reply = reply_in_thread(root, mentioning_me("An answer"))

    assert_equal [ 1, 1 ], [ badge(@alpha), thread_badge(root) ]
    group = group_for(@alpha)
    assert_equal 1, group["unread_count"]
    message = group["messages"].sole
    assert_equal [ reply.id, root.id, true ], message.values_at("id", "thread_root_id", "in_thread_only")
    assert_match "An answer", message["excerpt"]
  end

  test "reading the thread takes the reply that mentions the user off the channel badge, and the rest off the thread's" do
    root = post_in(@alpha, "Their question", at: 2.hours.ago)
    roots_read(@alpha)
    reply_in_thread(root, "Mine too", user: @user)
    reply_in_thread(root, "Thanks")
    reply_in_thread(root, mentioning_me("See this"))
    post_in(@alpha, "Something else")

    assert_equal [ 2, 2 ], [ badge(@alpha), thread_badge(root) ]

    post "/api/v1/channels/#{@alpha.id}/messages/#{root.id}/mark_read", as: :json
    assert_response :success
    assert_equal [ 1, 0 ], [ badge(@alpha), thread_badge(root) ]
    assert_equal [ "Something else" ], group_for(@alpha)["messages"].map { |m| m["excerpt"] }
  end

  # The root author's participation is created with the first
  # reply, after UnreadTracker ran, so it counts that reply itself
  test "the first reply in the user's thread is on its thread badge, and reading the thread clears it" do
    root = post_in(@alpha, "My question", user: @user, at: 2.hours.ago)
    reply_in_thread(root, "An answer")

    assert_equal [ 0, 1 ], [ badge(@alpha), thread_badge(root) ]

    post "/api/v1/channels/#{@alpha.id}/messages/#{root.id}/mark_read", as: :json
    assert_response :success
    assert_equal [ 0, 0 ], [ badge(@alpha), thread_badge(root) ]
  end

  test "the first reply in the user's thread sent to the channel too is taken off both by reading the thread" do
    root = post_in(@alpha, "My question", user: @user, at: 2.hours.ago)
    ThreadReplyService.create(message: Message.new(content: "<div>Here too</div>", also_in_channel: true), user: @other,
                              channel: @alpha, root_message: root, organization: @organization)

    assert_equal [ 1, 1 ], [ badge(@alpha), thread_badge(root) ]

    post "/api/v1/channels/#{@alpha.id}/messages/#{root.id}/mark_read", as: :json
    assert_equal 0, badge(@alpha)
  end

  test "the root author's own first reply leaves their thread badge at 0" do
    root = post_in(@alpha, "My question", user: @user, at: 2.hours.ago)
    reply_in_thread(root, "Adding to it", user: @user)

    assert_equal [ 0, 0 ], [ badge(@alpha), thread_badge(root) ]
  end

  test "deleting the first reply in the user's thread takes it off the thread badge" do
    root = post_in(@alpha, "My question", user: @user, at: 2.hours.ago)
    reply = reply_in_thread(root, "An answer")
    assert_equal [ 0, 1 ], [ badge(@alpha), thread_badge(root) ]

    delete_message(reply, as: @other)

    assert_equal [ 0, 0 ], [ badge(@alpha), thread_badge(root) ]
  end

  test "a bot's reply in the user's thread through the bot API is on the thread badge only" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Unreads bot")
    bot.save!
    bot.user.ensure_membership_in(@alpha)
    root = post_in(@alpha, "Deploy please", user: @user, at: 2.hours.ago)

    post "/api/v1/channels/#{@alpha.id}/messages/#{root.id}/replies", params: { message: { content: "<div>Deployed</div>" } },
      headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json
    assert_response :success

    assert_equal [ 0, 1 ], [ badge(@alpha), thread_badge(root) ]
    assert_nil group_for(@alpha)
  end

  test "replies in threads the user isn't in, or muted, are on neither" do
    theirs = post_in(@alpha, "Not mine", at: 2.hours.ago)
    mine = post_in(@alpha, "Mine, muted", user: @user, at: 2.hours.ago)
    ThreadParticipation.create!(user: @user, root_message: mine, muted: true)
    roots_read(@alpha)
    reply_in_thread(theirs, "Between others")
    reply_in_thread(mine, "Muted reply")

    assert_equal 0, badge(@alpha)
    assert_nil group_for(@alpha)
  end

  test "a group whose badge counts only a deleted message is kept, without messages" do
    post_in(@alpha, "Gone").update!(deleted_at: Time.current)

    assert_equal 1, badge(@alpha)
    group = group_for(@alpha)
    assert_equal [ [], 0, 1 ], group.values_at("messages", "more_count", "unread_count")
  end

  # Deleting a message takes it off the badges that counted it
  def delete_message(message, as:)
    log_in_as as
    delete "/api/v1/channels/#{message.channel_id}/messages/#{message.id}", as: :json
    assert_response :success
    log_in_as @user
  end

  def unread_counts_sent(user)
    broadcasts(NotificationsChannel.broadcasting_for(user)).map { |data| JSON.parse(data) }
      .select { |data| data["type"] == "unread_counts" }
  end

  test "a message its author deletes comes off the badge, and the user is sent their counts" do
    message = post_in(@alpha, "Oops")
    assert_equal 1, badge(@alpha)

    delete_message(message, as: @other)

    assert_equal 0, badge(@alpha)
    assert_nil group_for(@alpha)
    assert_equal 0, unread_counts_sent(@user).last.dig("counts", @alpha.id.to_s)
  end

  test "a message an owner deletes comes off the badge; the rest stay counted" do
    post_in(@alpha, "Keep", at: 20.minutes.ago)
    message = post_in(@alpha, "Remove", at: 10.minutes.ago)
    owner = create_user("unreads-api-owner@example.com", "Unreads Owner")
    OrganizationMembership.create!(user: owner, organization: @organization, role: "owner")
    ChannelMembership.create!(user: owner, channel: @alpha)
    assert_equal 2, badge(@alpha)

    delete_message(message, as: owner)

    assert_equal 1, badge(@alpha)
    assert_equal [ "Keep" ], group_for(@alpha)["messages"].map { |m| m["excerpt"] }
  end

  test "a message before the read point leaves the badge alone" do
    read = post_in(@alpha, "Seen", at: 2.hours.ago)
    post_in(@alpha, "New", at: 10.minutes.ago)
    roots_read(@alpha)
    @alpha.channel_memberships.find_by!(user: @user).update!(unread_count: 1)

    delete_message(read, as: @other)

    assert_equal 1, badge(@alpha)
  end

  test "a muted channel's count only goes down for a message that mentions the user" do
    membership = @alpha.channel_memberships.find_by!(user: @user)
    membership.update!(muted: true)
    plain = post_in(@alpha, "Plain")
    mention = post_in(@alpha, "Hey")
    Mention.create!(message: mention, user: @user)
    membership.update!(unread_count: 1)

    delete_message(plain, as: @other)
    assert_equal 1, badge(@alpha)

    delete_message(mention, as: @other)
    assert_equal 0, badge(@alpha)
  end

  test "a reply only in the user's thread that mentions them comes off the channel and thread badges" do
    root = post_in(@alpha, "Their question", at: 2.hours.ago)
    roots_read(@alpha)
    reply_in_thread(root, "Mine too", user: @user)
    reply = reply_in_thread(root, mentioning_me("An answer"))
    participation = ThreadParticipation.find_by!(user: @user, root_message: root)
    assert_equal [ 1, 1 ], [ badge(@alpha), participation.unread_count ]

    delete_message(reply, as: @other)

    assert_equal [ 0, 0 ], [ badge(@alpha), participation.reload.unread_count ]
    assert_nil group_for(@alpha)
  end

  test "a reply in a thread the user already read leaves the badge alone" do
    root = post_in(@alpha, "Their question", at: 2.hours.ago)
    roots_read(@alpha)
    reply_in_thread(root, "Mine too", user: @user)
    reply = reply_in_thread(root, mentioning_me("An answer"))
    post "/api/v1/channels/#{@alpha.id}/messages/#{root.id}/mark_read", as: :json
    assert_equal 0, badge(@alpha)
    post_in(@alpha, "Something else")
    assert_equal 1, badge(@alpha)

    delete_message(reply, as: @other)

    assert_equal 1, badge(@alpha)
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

  # The Activity → Unreads badge agrees with the page, which
  # leaves out archived and deleted channels
  def organization_count
    @user.unread_counts_for_organizations[@organization.id].to_i
  end

  test "archiving a channel takes its unread off the badges, and unarchiving puts it back" do
    post_in(@alpha, "Before archiving")
    post_in(@beta, "Elsewhere")
    assert_equal 2, organization_count

    patch "/api/v1/channels/#{@alpha.id}/archive", as: :json
    assert_response :success

    assert_equal 1, organization_count
    assert_equal [ @beta.id ], groups.map { |g| g["id"] }
    sent = unread_counts_sent(@user).last
    assert_equal 1, sent.dig("organization_counts", @organization.id.to_s)
    assert_not sent["counts"].key?(@alpha.id.to_s)
    assert_equal 1, badge(@alpha), "the count itself stays"

    patch "/api/v1/channels/#{@alpha.id}/unarchive", as: :json
    assert_response :success

    assert_equal 2, organization_count
    assert_equal 2, unread_counts_sent(@user).last.dig("organization_counts", @organization.id.to_s)
    assert_equal [ @alpha.id, @beta.id ].sort, groups.map { |g| g["id"] }.sort
  end

  test "deleting a channel takes its unread off the badges" do
    post_in(@alpha, "Before deleting")
    post_in(@beta, "Elsewhere")

    delete "/api/v1/channels/#{@alpha.id}", as: :json
    assert_response :success

    assert_equal 1, organization_count
    assert_equal [ @beta.id ], groups.map { |g| g["id"] }
    assert_equal 1, unread_counts_sent(@user).last.dig("organization_counts", @organization.id.to_s)
  end

  test "a revoked bot's archived DM is off the badges" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Unreads bot")
    bot.save!
    dm = Channel.find_or_create_dm([ @user.id, bot.user.id ], @organization)
    @created_objects << dm
    dm.channel_memberships.find_by!(user: @user).update!(last_read_at: 1.hour.ago)
    post_in(dm, "From the bot", user: bot.user)
    assert_equal 1, organization_count

    bot.revoke!

    assert_equal 0, organization_count
    assert_equal 0, unread_counts_sent(@user).last.dig("organization_counts", @organization.id.to_s).to_i
    assert_empty groups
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

  # The read points go into the SQL as values (PCORE-452): to the microsecond
  test "a message just after the read point is unread, one at it is not" do
    read_at = Time.utc(2026, 11, 15, 10, 0, 0, 500_000)
    ChannelMembership.find_by!(user: @user, channel: @alpha).update!(last_read_at: read_at)
    # Not post_in: travel_to drops the microseconds
    [ [ "At the read point", read_at ], [ "Just after", read_at + 0.001 ] ].each do |text, at|
      Message.create!(user: @other, channel: @alpha, content: "<div>#{text}</div>", created_at: at)
    end
    ChannelMembership.find_by!(user: @user, channel: @alpha).update!(unread_count: 1)

    assert_equal [ "Just after" ], group_for(@alpha)["messages"].map { |m| m["excerpt"] }
  end

  test "a channel never read lists all its messages" do
    ChannelMembership.find_by!(user: @user, channel: @alpha).update!(last_read_at: nil)
    post_in(@alpha, "Old", at: 3.days.ago)
    post_in(@alpha, "New")
    ChannelMembership.find_by!(user: @user, channel: @alpha).update!(unread_count: 2)

    assert_equal [ "Old", "New" ], group_for(@alpha)["messages"].map { |m| m["excerpt"] }
  end

  # PCORE-605: the sidebar's Unreads badge is organization_counts, and the
  # page sets it from this response, so the two always agree. A plain root
  # message from someone else, as in the owner's #general.
  test "the badges sent with the list count what it lists" do
    message = post_in(@alpha, "Hello from the other side")

    get "/api/v1/unreads", as: :json
    body = response.parsed_body

    assert_equal 1, badge(@alpha)
    assert_equal [ message.id ], body["groups"].flat_map { |group| group["messages"].map { |m| m["id"] } }
    assert_equal 1, body.dig("unread_counts", "organization_counts", @organization.id.to_s)
    assert_equal 1, body.dig("unread_counts", "counts", @alpha.id.to_s)
  end

  # Read on another device: the list is empty, and so is the badge sent with
  # it, where the phone's own badge had stayed at 1
  test "after a read elsewhere, the badges sent with the empty list are zero" do
    post_in(@alpha, "Read on the desktop")
    @alpha.channel_memberships.find_by!(user: @user).mark_as_read!

    get "/api/v1/unreads", as: :json
    body = response.parsed_body

    assert_empty body["groups"]
    assert_equal 0, body.dig("unread_counts", "organization_counts", @organization.id.to_s)
  end

  test "requires login" do
    delete session_path
    get "/api/v1/unreads", as: :json
    assert_response :unauthorized
  end
end
