require "test_helper"

# channel_summary reads the members of DMs only, so the Unreads page and a
# page of forwards load the members of the DMs among them and of no other
# channel (PCORE-454). Each endpoint sees a DM and a busy channel.
class SummaryMemberPreloadsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("summary-preloads-me@example.com", "Preloads Me")
    @other = create_user("summary-preloads-other@example.com", "Preloads Other")
    @organization = create_organization("Summary Preloads Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")

    @room = create_channel("preloads-room")
    @inbox = create_channel("preloads-inbox")
    [ @user, @other ].each { |user| [ @room, @inbox ].each { |channel| user.ensure_membership_in(channel) } }
    3.times do |i|
      extra = create_user("summary-preloads-extra-#{i}@example.com", "Preloads Extra #{i}")
      OrganizationMembership.create!(user: extra, organization: @organization, role: "member")
      extra.ensure_membership_in(@room)
    end
    @dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @created_objects << @dm
  end

  # A forward of a DM message and one of a busy channel's, posted in +channel+
  def post_forwards(channel, dm: @dm, author: @other)
    [ dm, @room ].each do |source|
      original = Message.create!(user: author, channel: source, content: "<div>In #{source.name}</div>")
      Message.create!(user: author, channel: channel, forwarded_message: original, content: "")
    end
  end

  # The channel ids of each load of whole channels' memberships
  def member_loads
    loads = []
    counter = lambda do |*, payload|
      next unless payload[:sql].match?(/\ASELECT "channel_memberships"\.\* FROM "channel_memberships" WHERE "channel_memberships"\."channel_id" (= \S+|IN \([^)]*\))\z/)

      binds = payload[:type_casted_binds]
      binds = binds.call if binds.respond_to?(:call)
      loads << (binds.presence || payload[:sql].scan(/\d+/)).map(&:to_i).sort
    end
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    loads
  end

  # One load, of the DM's members; the page's own channel may load its own
  def assert_dm_members_only(loads, viewed: nil)
    assert_equal [ [ @dm.id ] ], loads - [ [ viewed&.id ] ], "one load of DM members, the DM's only"
  end

  def card_channel_names(messages)
    messages.filter_map { |message| message.dig("forwarded", "channel", "name") }.sort
  end

  test "a channel's messages load the members of forwarded DMs only" do
    post_forwards(@inbox)
    log_in_as @user

    loads = member_loads { get "/api/v1/channels/#{@inbox.id}/messages", as: :json }

    assert_response :success
    assert_equal [ "Preloads Other", "preloads-room" ], card_channel_names(response.parsed_body["messages"])
    assert_dm_members_only(loads)
  end

  test "opening a channel loads the members of forwarded DMs only" do
    post_forwards(@inbox)
    log_in_as @user

    loads = member_loads { get "/api/v1/channels/#{@inbox.id}", params: { include: "messages" }, as: :json }

    assert_response :success
    assert_equal [ "Preloads Other", "preloads-room" ], card_channel_names(response.parsed_body["messages"])
    assert_dm_members_only(loads, viewed: @inbox)
  end

  test "an existing DM's messages load the members of forwarded DMs only" do
    third = create_user("summary-preloads-third@example.com", "Preloads Third")
    OrganizationMembership.create!(user: third, organization: @organization, role: "member")
    third_dm = Channel.find_or_create_dm([ @user.id, third.id ], @organization)
    @created_objects << third_dm
    post_forwards(third_dm, author: @user)
    log_in_as @user

    loads = member_loads do
      get "/api/v1/channels/check_existing_dm", params: { member_ids: [ third.id ] }, as: :json
    end

    assert_response :success
    assert_equal [ "Preloads Other", "preloads-room" ], card_channel_names(response.parsed_body["messages"])
    assert_dm_members_only(loads)
  end

  test "a bot's events load the members of forwarded DMs only" do
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Preloads bot")
    bot.save!
    [ @room, @inbox ].each { |channel| bot.user.ensure_membership_in(channel) }
    @dm = Channel.find_or_create_dm([ @user.id, bot.user.id ], @organization)
    @created_objects << @dm
    post_forwards(@inbox, author: @user)

    loads = member_loads { get "/api/v1/bot/events", params: { after_id: 0 }, headers: { "Authorization" => "Bearer #{bot.token}" }, as: :json }

    assert_response :success
    assert_equal [ "Preloads Me", "preloads-room" ], card_channel_names(response.parsed_body["events"])
    assert_dm_members_only(loads)
  end

  test "the Unreads page loads the members of unread DMs only" do
    [ @dm, @room ].each do |channel|
      Message.create!(user: @other, channel: channel, content: "<div>Unread in #{channel.name}</div>")
      ChannelMembership.find_by!(user: @user, channel: channel).update_columns(unread_count: 1)
    end
    log_in_as @user

    loads = member_loads { get "/api/v1/unreads", as: :json }

    assert_response :success
    assert_equal [ "Preloads Other", "preloads-room" ], response.parsed_body["groups"].map { |group| group["name"] }.sort
    assert_dm_members_only(loads)
  end
end
