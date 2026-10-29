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

  # PCORE-245: the owner's "Get started" checklist, ticked from real state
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
      { "invite_team" => false, "create_channel" => false, "organization_icon" => false,
        "send_message" => false, "channel_id" => general.id },
      get_started
    )
  end

  test "invite your team is done by another member, a pending invitation or a usable invite link" do
    assert_equal true, get_started["invite_team"], "another member"

    solo_owner!
    assert_equal false, get_started["invite_team"]

    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "dash-invitee@example.com")
    assert_equal true, get_started["invite_team"], "pending invitation"

    invitation.update_columns(expires_at: 1.day.ago)
    assert_equal false, get_started["invite_team"], "expired invitations don't count"

    link = OrganizationJoinLink.create!(organization: @organization, created_by: @user)
    assert_equal true, get_started["invite_team"], "invite link"

    link.update_columns(revoked_at: Time.current)
    assert_equal false, get_started["invite_team"], "revoked links don't count"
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
