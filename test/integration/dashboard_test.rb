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

  test "asks a solo owner to invite their team until someone joins or is invited" do
    get api_v1_dashboard_path, as: :json
    assert_equal false, response.parsed_body["invite_team"], "two members already"

    OrganizationMembership.find_by(user: @other, organization: @organization).destroy!
    get api_v1_dashboard_path, as: :json
    assert_equal true, response.parsed_body["invite_team"]

    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "dash-invitee@example.com")
    get api_v1_dashboard_path, as: :json
    assert_equal false, response.parsed_body["invite_team"], "pending invitation"

    invitation.update_columns(expires_at: 1.day.ago)
    get api_v1_dashboard_path, as: :json
    assert_equal true, response.parsed_body["invite_team"], "expired invitations don't count"
  end

  test "does not ask a member to invite the team" do
    OrganizationMembership.find_by(user: @user, organization: @organization).update!(role: "member")
    OrganizationMembership.find_by(user: @other, organization: @organization).destroy!

    get api_v1_dashboard_path, as: :json

    assert_equal false, response.parsed_body["invite_team"]
  end
end
