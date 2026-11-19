require "test_helper"

class DashboardTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("dashboard-owner@example.com", "Dash Owner")
    @other = create_user("dashboard-other@example.com", "Dash Other")
    @organization = create_organization("Dashboard Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("dash-busy")
    @quiet = create_channel("dash-quiet")
    @membership = ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @user, channel: @quiet)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  test "requires login" do
    delete session_path
    get api_v1_dashboard_path, as: :json
    assert_not_equal 200, response.status
  end

  test "lists unread channels, skipping read and muted ones" do
    @membership.update_columns(unread_count: 3)

    get api_v1_dashboard_path, as: :json

    assert_response :success
    unread = response.parsed_body["unread_channels"]
    assert_equal [ @channel.id ], unread.map { |c| c["id"] }
    assert_equal 3, unread.first["unread_count"]
    assert_equal "dash-busy", unread.first["name"]

    @membership.update_columns(notification_level: "muted")
    get api_v1_dashboard_path, as: :json
    assert_empty response.parsed_body["unread_channels"]
  end

  test "lists recent mentions in this organization only" do
    message = Message.create!(user: @other, channel: @channel, content: "<div>Hey Dash Owner, look at this</div>")
    Mention.create!(message: message, user: @user)

    elsewhere_org = Organization.create!(name: "Elsewhere Org")
    OrganizationMembership.create!(user: @user, organization: elsewhere_org, role: "member")
    elsewhere = Channel.create!(name: "elsewhere", organization: elsewhere_org, created_by: @user)
    ChannelMembership.create!(user: @user, channel: elsewhere)
    Mention.create!(message: Message.create!(user: @user, channel: elsewhere, content: "<div>Other org</div>"), user: @user)

    get api_v1_dashboard_path, as: :json

    mentions = response.parsed_body["recent_mentions"]
    assert_equal 1, mentions.size
    assert_equal message.id, mentions.first["thread_root_id"]
    assert_equal "Hey Dash Owner, look at this", mentions.first["message"]["excerpt"]
    assert_equal "Dash Other", mentions.first["message"]["user"]["name"]
    assert_equal @channel.id, mentions.first["channel"]["id"]
  end

  test "keeps the mentioned name in the excerpt" do
    content = %(<div>Hey <figure data-trix-attachment='{"content":"<span class=\\"mention\\">@Dash Owner</span>","contentType":"text/x-mention"}'></figure> can you review the plan?</div>)
    message = Message.create!(user: @other, channel: @channel, content: content)
    Mention.create!(message: message, user: @user)

    get api_v1_dashboard_path, as: :json

    assert_equal "Hey @Dash Owner can you review the plan?", response.parsed_body["recent_mentions"].first["message"]["excerpt"]
  end

  test "hides mentions from deleted messages and channels the user left" do
    deleted = Message.create!(user: @other, channel: @channel, content: "<div>Gone</div>")
    Mention.create!(message: deleted, user: @user)
    deleted.update_columns(deleted_at: Time.current)

    left = create_channel("dash-left")
    Mention.create!(message: Message.create!(user: @other, channel: left, content: "<div>Not a member</div>"), user: @user)

    get api_v1_dashboard_path, as: :json

    assert_empty response.parsed_body["recent_mentions"]
  end

  test "lists threads the user participates in, most recently replied first" do
    older = Message.create!(user: @user, channel: @channel, content: "<div>Older thread</div>")
    newer = Message.create!(user: @user, channel: @channel, content: "<div>Newer thread</div>")
    unrelated = Message.create!(user: @other, channel: @channel, content: "<div>Not mine</div>")
    Message.create!(user: @other, channel: @channel, thread_root: older, content: "<div>r1</div>", created_at: 2.hours.ago)
    Message.create!(user: @other, channel: @channel, thread_root: newer, content: "<div>r2</div>", created_at: 1.minute.ago)
    Message.create!(user: @other, channel: @channel, thread_root: unrelated, content: "<div>r3</div>")
    ThreadParticipation.find_or_create_by!(user: @user, root_message: older)
    ThreadParticipation.find_or_create_by!(user: @user, root_message: newer).update!(unread_count: 1)
    ThreadParticipation.where(user: @user, root_message: unrelated).delete_all

    get api_v1_dashboard_path, as: :json

    threads = response.parsed_body["recent_threads"]
    assert_equal [ newer.id, older.id ], threads.map { |t| t["id"] }
    assert_equal 1, threads.first["unread_count"]
    assert_equal 1, threads.first["reply_count"]
    assert threads.first["last_reply_at"].present?
  end

  test "the last reply time skips deleted replies" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    kept = Message.create!(user: @other, channel: @channel, thread_root: root, content: "<div>Kept</div>", created_at: 2.hours.ago)
    Message.create!(user: @other, channel: @channel, thread_root: root, content: "<div>Gone</div>", created_at: 1.minute.ago)
      .update_columns(deleted_at: Time.current)
    ThreadParticipation.find_or_create_by!(user: @user, root_message: root)

    get api_v1_dashboard_path, as: :json

    assert_equal kept.created_at.iso8601, response.parsed_body["recent_threads"].first["last_reply_at"]
  end

  # channel_summary reads the members of DMs only (PCORE-453)
  test "names DMs after the other member in every widget, loading no other channel's members" do
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @created_objects << dm
    add_widget_rows(dm, "In the DM")
    add_widget_rows(@channel, "In the channel")

    queries = []
    counter = ->(*, payload) { queries << payload[:sql] }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { get api_v1_dashboard_path, as: :json }

    body = response.parsed_body
    [ body["unread_channels"], body["recent_mentions"].map { |m| m["channel"] }, body["recent_threads"].map { |t| t["channel"] } ].each do |channels|
      assert_equal [ "Dash Other", "dash-busy" ], channels.map { |c| c["name"] }.sort
    end
    # The DM shows up in all three widgets as separate objects; any load of
    # its members after the preload would be another query like this
    member_loads = queries.grep(/"channel_memberships"."channel_id" (=|IN) /)
    assert_equal 1, member_loads.size, "one preload of DM members for all three widgets: #{member_loads}"
    assert_match(/"channel_memberships"."channel_id" = (\?|\$1)/, member_loads.first, "the DM's members only")
  end

  test "the widgets are a fixed number of queries" do
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    @created_objects << dm
    add_widget_rows(dm, "First")
    # The first visit records the Get started steps, once
    get api_v1_dashboard_path, as: :json
    few = count_queries { get api_v1_dashboard_path, as: :json }
    assert_equal 1, response.parsed_body["recent_threads"].size

    third = create_user("dashboard-third@example.com", "Dash Third")
    OrganizationMembership.create!(user: third, organization: @organization, role: "member")
    other_dm = Channel.find_or_create_dm([ @user.id, third.id ], @organization)
    @created_objects << other_dm
    add_widget_rows(other_dm, "Second DM", author: third)
    [ @channel, @quiet ].each { |channel| add_widget_rows(channel, "In #{channel.name}") }

    assert_equal few, count_queries { get api_v1_dashboard_path, as: :json }
    assert_equal 4, response.parsed_body["recent_threads"].size
    assert_equal 4, response.parsed_body["unread_channels"].size
  end

  # One row in each widget for +channel+: an unread count, a mention of
  # the user and a thread they follow
  def add_widget_rows(channel, text, author: @other)
    ChannelMembership.find_or_create_by!(user: @user, channel: channel).update_columns(unread_count: 1)
    root = Message.create!(user: author, channel: channel, content: "<div>#{text}</div>")
    Mention.create!(message: root, user: @user)
    Message.create!(user: author, channel: channel, thread_root: root, content: "<div>Reply</div>")
    ThreadParticipation.find_or_create_by!(user: @user, root_message: root)
  end

  # Counts query-cache hits too, as threads_api_test does: a cached N+1
  # still grows with the widgets
  def count_queries
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] unless payload[:name].in?([ "SCHEMA", "TRANSACTION" ]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    queries.size
  end

  # The owner's "Get started" checklist, ticked from real state
  def get_started
    get api_v1_dashboard_path, as: :json
    assert_response :success
    response.parsed_body["get_started"]
  end

  def solo_owner!
    OrganizationMembership.find_by(user: @other, organization: @organization).destroy!
    @organization.channels.where.not(name: "General").find_each(&:destroy!)
  end

  test "a fresh organization's owner sees every step open, with a link to the first channel" do
    solo_owner!
    general = @organization.channels.find_by!(name: "General")
    ChannelMembership.find_or_create_by!(user: @user, channel: general)

    assert_equal(
      { "invite_team" => false, "set_up_email" => nil, "create_channel" => false, "send_message" => false,
        "notifications" => false, "organization_icon" => false, "pending_invitations" => 0,
        "channel_id" => general.id },
      get_started
    )
  end

  test "invite your team is done only once someone else has joined, counting pending invitations meanwhile" do
    solo_owner!
    assert_equal false, get_started["invite_team"]
    assert_equal 0, get_started["pending_invitations"]

    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "dash-invitee@example.com")
    OrganizationJoinLink.create!(organization: @organization, created_by: @user)
    assert_equal false, get_started["invite_team"], "an invitation or invite link is not a teammate"
    assert_equal 1, get_started["pending_invitations"]

    OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "dash-expired@example.com")
      .update_columns(expires_at: 1.day.ago)
    assert_equal 1, get_started["pending_invitations"], "expired invitations don't count"

    invitation.update!(accepted_at: Time.current)
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    assert_equal true, get_started["invite_team"], "the invitee joined"
    assert_equal 0, get_started["pending_invitations"]
  end

  test "set up email shows only without SMTP, and stays, ticked, once it is set up" do
    assert_nil get_started["set_up_email"], "mail configured from the start: not in the list"
    assert_not @organization.get_started_steps.exists?(step: "set_up_email")

    ApplicationMailer.stub(:configured?, false) do
      assert_equal false, get_started["set_up_email"]
    end
    assert_nil @organization.get_started_steps.find_by!(step: "set_up_email").completed_at

    freeze_time do
      assert_equal true, get_started["set_up_email"]
      assert_equal Time.current, @organization.get_started_steps.find_by!(step: "set_up_email").completed_at
    end
  end

  test "set up email is never shown to members" do
    OrganizationMembership.find_by(user: @user, organization: @organization).update!(role: "member")

    ApplicationMailer.stub(:configured?, false) { assert_nil get_started }
  end

  test "turn on notifications is done once the owner has a push subscription" do
    assert_equal false, get_started["notifications"]

    PushSubscription.create!(user: @other, endpoint: "https://push.example.com/other", p256dh: "key", auth: "auth")
    assert_equal false, get_started["notifications"], "someone else's subscription"

    PushSubscription.create!(user: @user, endpoint: "https://push.example.com/owner", p256dh: "key", auth: "auth")
    assert_equal true, get_started["notifications"]
  end

  test "each step is recorded when first shown, with the time its outcome happened" do
    solo_owner!
    get_started
    steps = @organization.get_started_steps.order(:step).pluck(:step, :completed_at).to_h
    assert_equal %w[create_channel invite_team notifications organization_icon send_message], steps.keys
    assert steps.values.all?(&:nil?)

    joined_at = 2.days.ago.change(usec: 0)
    membership = OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    membership.update_columns(created_at: joined_at)
    message = Message.create!(user: @user, channel: @organization.channels.find_by!(name: "General"), content: "<div>Hi</div>")
    get_started

    recorded = @organization.get_started_steps.pluck(:step, :completed_at).to_h
    assert_equal joined_at, recorded["invite_team"]
    assert_equal message.created_at.change(usec: 0), recorded["send_message"].change(usec: 0)
    assert_nil recorded["create_channel"]

    assert_no_difference -> { OrganizationGetStartedStep.count } do
      get_started
    end
  end

  test "create a channel is done once there is more than General, DMs aside" do
    solo_owner!
    assert_equal false, get_started["create_channel"]

    Channel.create!(name: "dm", kind: :dm, organization: @organization, created_by: @user)
    assert_equal false, get_started["create_channel"], "a DM is not a channel"

    create_channel("dash-new")
    assert_equal true, get_started["create_channel"]
  end

  test "set an icon is done once the organization has one" do
    assert_equal false, get_started["organization_icon"]

    @organization.icon.attach(fixture_file_upload("avatar.png", "image/png"))
    assert_equal true, get_started["organization_icon"]
  end

  test "send your first message is done once the owner posted in this organization" do
    Message.create!(user: @other, channel: @channel, content: "<div>Someone else</div>")
    assert_equal false, get_started["send_message"]

    elsewhere_org = Organization.create!(name: "Elsewhere Org")
    elsewhere = Channel.create!(name: "elsewhere", organization: elsewhere_org, created_by: @user)
    Message.create!(user: @user, channel: elsewhere, content: "<div>Other org</div>")
    assert_equal false, get_started["send_message"], "another organization's message"

    Message.create!(user: @user, channel: @channel, content: "<div>Hello</div>")
    assert_equal true, get_started["send_message"]
  end

  test "the card goes away once every step is done" do
    create_channel("dash-new")
    @organization.icon.attach(fixture_file_upload("avatar.png", "image/png"))
    Message.create!(user: @user, channel: @channel, content: "<div>Hello</div>")
    assert_equal false, get_started["notifications"], "until notifications are on"

    PushSubscription.create!(user: @user, endpoint: "https://push.example.com/owner", p256dh: "key", auth: "auth")
    assert_nil get_started
  end

  test "members never get the card" do
    OrganizationMembership.find_by(user: @user, organization: @organization).update!(role: "member")

    assert_nil get_started
  end

  test "the owner can dismiss the card for good in this organization" do
    assert_not_nil get_started

    delete api_v1_dashboard_get_started_path, as: :json
    assert_response :no_content
    assert_nil get_started
    assert_not_nil OrganizationMembership.find_by(user: @user, organization: @organization).get_started_dismissed_at

    other_org = Organization.create!(name: "Other Owned Org")
    OrganizationMembership.create!(user: @user, organization: other_org, role: "owner")
    assert_nil OrganizationMembership.find_by(user: @user, organization: other_org).get_started_dismissed_at
  end

  test "a member cannot dismiss the card" do
    OrganizationMembership.find_by(user: @user, organization: @organization).update!(role: "member")

    delete api_v1_dashboard_get_started_path, as: :json

    assert_response :forbidden
    assert_nil OrganizationMembership.find_by(user: @user, organization: @organization).get_started_dismissed_at
  end
end
