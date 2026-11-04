require "test_helper"

# PCORE-233: membership, role and channel changes each write one audit event,
# which owners read through /api/v1/audit_events (organization from the session).
class AuditEventsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("audit-owner@example.com", "Audit Owner")
    @member = create_user("audit-member@example.com", "Audit Member")
    @outsider = create_user("audit-outsider@example.com", "Audit Outsider")
    @organization = create_organization("Audit Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
  end

  def last_event
    @organization.audit_events.order(:id).last
  end

  def assert_one_event(action, actor:, target:, metadata: {})
    assert_difference -> { @organization.audit_events.count }, 1 do
      yield
    end
    event = last_event
    assert_equal action, event.action
    assert_equal actor, event.actor
    target.nil? ? assert_nil(event.target) : assert_equal(target, event.target)
    assert_equal metadata.stringify_keys, event.metadata.slice(*metadata.keys.map(&:to_s))
  end

  # Membership

  test "accepting an invitation writes member_joined via invitation" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: @outsider.email)
    log_in_as @outsider
    assert_one_event("member_joined", actor: @outsider, target: @outsider, metadata: { via: "invitation", invited_by_id: @user.id }) do
      post accept_invitation_onboarding_organization_path(@organization), as: :json
    end
    assert invitation.reload.accepted?
  end

  test "joining through an invite link writes member_joined via link" do
    link = @organization.join_links.create!(created_by: @user, expires_at: 7.days.from_now)
    log_in_as @outsider
    assert_one_event("member_joined", actor: @outsider, target: @outsider, metadata: { via: "link" }) do
      post "/join/#{link.token}", as: :json
    end

    # Opening the link again as a member writes nothing
    assert_no_difference -> { @organization.audit_events.count } do
      post "/join/#{link.token}", as: :json
    end
  end

  # PCORE-310
  test "rescinding a pending invitation writes member_invitation_rescinded with the email, through the API and the settings page" do
    log_in_as @user
    [
      ->(invitation) { delete rescind_invitation_api_v1_organization_path(@organization, invitation_id: invitation.id), as: :json },
      ->(invitation) { delete organization_organization_settings_rescind_invitation_path(@organization, invitation_id: invitation.id) }
    ].each do |rescind|
      invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @member, email: "alice@example.com")
      assert_difference -> { @organization.audit_events.count }, 1 do
        rescind.call(invitation)
      end
      assert_equal [ "member_invitation_rescinded", @user, nil ], [ last_event.action, last_event.actor, last_event.target_type ]
      assert_equal({ "email" => "alice@example.com", "role" => "member" }, last_event.metadata)
      assert_nil last_event.target_name
      assert_not OrganizationInvitation.exists?(invitation.id)
    end
    assert_includes @organization.audit_events.filtered(kind: "membership").pluck(:action), "member_invitation_rescinded"
  end

  test "rescinding an accepted invitation, or as a member, writes nothing" do
    invitation = OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: @outsider.email)
    @created_objects << invitation
    log_in_as @member
    assert_no_difference -> { AuditEvent.count } do
      delete rescind_invitation_api_v1_organization_path(@organization, invitation_id: invitation.id), as: :json
    end
    assert_response :forbidden

    invitation.update!(accepted_at: Time.current)
    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      delete rescind_invitation_api_v1_organization_path(@organization, invitation_id: invitation.id), as: :json
      delete organization_organization_settings_rescind_invitation_path(@organization, invitation_id: invitation.id)
    end
    assert OrganizationInvitation.exists?(invitation.id)
  end

  test "leaving writes member_left" do
    log_in_as @member
    assert_one_event("member_left", actor: @member, target: @member) do
      delete leave_api_v1_organization_path(@organization), as: :json
    end
    assert_response :success
  end

  # PCORE-306: the row keeps the name and role from before anonymization
  test "deleting the account writes member_left in each organization, with the name it had" do
    other = create_organization("Audit Other Org")
    OrganizationMembership.create!(user: @member, organization: other, role: "guest")
    log_in_as @member
    assert_difference -> { other.audit_events.where(action: "member_left").count }, 1 do
      assert_one_event("member_left", actor: @member, target: @member,
        metadata: { account_deleted: true, name: "Audit Member", role: "member" }) do
        delete "/api/v1/users/current", params: { current_password: "parletto-demo-42" }, as: :json
      end
    end
    assert_response :success
    assert_equal User::DELETED_NAME, @member.reload.name
    assert_equal({ "account_deleted" => true, "name" => "Audit Member", "role" => "guest" },
      other.audit_events.order(:id).last.metadata)

    log_in_as @user
    get api_v1_audit_events_path(kind: "membership"), as: :json
    event = response.parsed_body["audit_events"].first
    assert_equal "member_left", event["action"]
    assert_equal "Audit Member", event["actor"]["name"]
    assert_equal "Audit Member", event["target"]["name"]

    get "/api/v1/audit_events.csv", params: { kind: "membership" }
    assert_includes response.body.lines[1], "Audit Member,deleted-#{@member.id}@parletto.invalid,member_left,User,#{@member.id},Audit Member,"
  end

  test "a wrong password deletes nothing and writes no event" do
    log_in_as @member
    assert_no_difference -> { AuditEvent.count } do
      delete "/api/v1/users/current", params: { current_password: "wrong" }, as: :json
    end
    assert_response :unprocessable_entity
    assert_equal "Audit Member", @member.reload.name
  end

  test "a deleted user's other events and older account deletion rows show the anonymized name" do
    AuditEvent.record!(organization: @organization, actor: @member, action: "member_left",
      target: @member, metadata: { account_deleted: true })
    AuditEvent.record!(organization: @organization, actor: @member, action: "password_changed")
    @member.update_columns(name: User::DELETED_NAME)

    log_in_as @user
    get api_v1_audit_events_path, as: :json
    events = response.parsed_body["audit_events"].first(2)
    assert_equal [ User::DELETED_NAME ] * 2, events.map { |e| e["actor"]["name"] }
    assert_equal User::DELETED_NAME, events.last["target"]["name"]
  end

  test "removing a member writes member_removed, through the API and the settings page" do
    log_in_as @user
    assert_one_event("member_removed", actor: @user, target: @member) do
      delete remove_member_api_v1_organization_path(@organization, user_id: @member.id), as: :json
    end
    assert_response :success

    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    assert_one_event("member_removed", actor: @user, target: @member) do
      delete organization_organization_settings_remove_member_path(@organization, user_id: @member.id), as: :json
    end
    assert_response :success
  end

  test "changing a role writes member_role_changed with from and to" do
    log_in_as @user
    assert_one_event("member_role_changed", actor: @user, target: @member, metadata: { from: "member", to: "owner" }) do
      patch update_member_role_api_v1_organization_path(@organization, user_id: @member.id), params: { role: "owner" }, as: :json
    end
    assert_response :success

    assert_one_event("member_role_changed", actor: @user, target: @member, metadata: { from: "owner", to: "member" }) do
      patch organization_organization_settings_update_member_role_path(@organization, user_id: @member.id), params: { role: "member" }, as: :json
    end
    assert_response :success

    # Setting the role it already has is not a change
    assert_no_difference -> { @organization.audit_events.count } do
      patch update_member_role_api_v1_organization_path(@organization, user_id: @member.id), params: { role: "member" }, as: :json
    end
  end

  test "a refused removal writes nothing" do
    log_in_as @member
    assert_no_difference -> { AuditEvent.count } do
      delete remove_member_api_v1_organization_path(@organization, user_id: @user.id), as: :json
    end
    assert_response :forbidden
  end

  # Channels

  test "creating, archiving and deleting a channel each write one event with its name" do
    log_in_as @user
    channel = nil
    assert_difference -> { @organization.audit_events.where(action: "channel_created").count }, 1 do
      post api_v1_channels_path, params: { channel: { name: "launch", private: "1" } }, as: :json
    end
    channel = @organization.channels.find_by!(name: "launch")
    @created_objects << channel
    assert_equal({ "name" => "launch", "private" => true }, last_event.metadata)
    assert_equal channel, last_event.target

    assert_one_event("channel_archived", actor: @user, target: channel, metadata: { name: "launch" }) do
      patch archive_api_v1_channel_path(channel), as: :json
    end
    assert_response :success

    assert_one_event("channel_deleted", actor: @user, target: channel, metadata: { name: "launch" }) do
      delete api_v1_channel_path(channel), as: :json
    end
    assert_response :success
  end

  test "a DM is not in the audit log" do
    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      post create_dm_api_v1_channels_path, params: { member_ids: [ @member.id ] }, as: :json
    end
  end

  # PCORE-310
  test "unarchiving an archived channel writes channel_unarchived with the channel as target" do
    channel = create_channel("old-project")
    channel.update!(archived_at: 1.day.ago)
    log_in_as @user
    assert_one_event("channel_unarchived", actor: @user, target: channel, metadata: { name: "old-project", private: false }) do
      patch unarchive_api_v1_channel_path(channel), as: :json
    end
    assert_response :success
    assert_equal "old-project", last_event.target_name
    assert_includes @organization.audit_events.filtered(kind: "channels").pluck(:action), "channel_unarchived"
  end

  test "unarchiving a channel that is not archived, or without permission, writes nothing" do
    channel = create_channel("old-project")
    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      patch unarchive_api_v1_channel_path(channel), as: :json
    end
    assert_response :unprocessable_entity

    channel.update!(archived_at: 1.day.ago)
    log_in_as @member
    assert_no_difference -> { AuditEvent.count } do
      patch unarchive_api_v1_channel_path(channel), as: :json
    end
    assert_response :forbidden
    assert channel.reload.archived?
  end

  # PCORE-314: editing a channel needs its members
  def joined_channel(name)
    channel = create_channel(name)
    [ @user, @member ].each { |user| ChannelMembership.create!(channel: channel, user: user) }
    channel
  end

  test "renaming a channel writes channel_updated with the old and new name" do
    channel = joined_channel("plans")
    log_in_as @user
    assert_one_event("channel_updated", actor: @user, target: channel,
      metadata: { name: "launch", private: false, changes: { "name" => %w[plans launch] } }) do
      patch api_v1_channel_path(channel), params: { channel: { name: "launch", description: "Launch day" } }, as: :json
    end
    assert_response :success
    assert_equal %w[name], last_event.metadata["changes"].keys
    assert_includes @organization.audit_events.filtered(kind: "channels").pluck(:action), "channel_updated"

    # The CSV keeps the name the channel had then
    channel.update!(name: "shipped")
    get "/api/v1/audit_events.csv", params: { kind: "channels" }
    assert_includes response.body.lines[1], "channel_updated,Channel,#{channel.id},launch,"
  end

  test "toggling only owners can post writes channel_updated with the change" do
    channel = joined_channel("news")
    log_in_as @user
    assert_one_event("channel_updated", actor: @user, target: channel,
      metadata: { name: "news", private: false, changes: { "only_owners_can_post" => [ false, true ] } }) do
      patch api_v1_channel_path(channel), params: { channel: { only_owners_can_post: true } }, as: :json
    end
    assert_response :success

    assert_one_event("channel_updated", actor: @user, target: channel,
      metadata: { changes: { "name" => %w[news announcements], "only_owners_can_post" => [ true, false ] } }) do
      patch api_v1_channel_path(channel), params: { channel: { name: "announcements", only_owners_can_post: false } }, as: :json
    end

    # Sending the same value again changes nothing
    assert_no_difference -> { AuditEvent.count } do
      patch api_v1_channel_path(channel), params: { channel: { name: "announcements", only_owners_can_post: false } }, as: :json
    end
    assert_response :success
  end

  test "editing only a channel's description writes nothing" do
    channel = joined_channel("plans")
    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      patch api_v1_channel_path(channel), params: { channel: { description: "What's next" } }, as: :json
    end
    assert_response :success
    assert_equal "What's next", channel.reload.description
  end

  test "a DM, a refused or an invalid channel update writes nothing" do
    dm = Channel.find_or_create_dm([ @user.id, @member.id ], @organization)
    @created_objects << dm
    channel = joined_channel("plans")
    create_channel("taken")

    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      patch api_v1_channel_path(dm), params: { channel: { name: "renamed-dm" } }, as: :json
      patch api_v1_channel_path(channel), params: { channel: { name: "taken" } }, as: :json
      assert_response :unprocessable_entity
    end

    log_in_as @member
    assert_no_difference -> { AuditEvent.count } do
      patch api_v1_channel_path(channel), params: { channel: { only_owners_can_post: true } }, as: :json
    end
    assert_response :forbidden
    assert_not channel.reload.only_owners_can_post?
  end

  # Private channel membership (PCORE-307)

  def create_private_channel(name)
    channel = Channel.create!(name: name, organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects << channel
    @user.ensure_membership_in(channel)
    channel
  end

  def member_events
    @organization.audit_events.where(action: %w[channel_member_added channel_member_removed])
  end

  test "adding people to a private channel writes channel_member_added with the names" do
    channel = create_private_channel("finance")
    log_in_as @user
    assert_one_event("channel_member_added", actor: @user, target: channel,
      metadata: { channel_name: "finance", user_name: "Audit Member", user_id: @member.id, self: false }) do
      patch api_v1_channel_path(channel), params: { member_ids: [ @member.id, @user.id ] }, as: :json
    end
    assert_response :success
    assert_equal "finance", last_event.target_name

    # Adding them again writes nothing
    assert_no_difference -> { AuditEvent.count } do
      patch api_v1_channel_path(channel), params: { member_ids: [ @member.id ] }, as: :json
    end
  end

  test "creating a private channel with people writes one channel_member_added each, not for the creator" do
    log_in_as @user
    assert_difference -> { member_events.count }, 1 do
      post api_v1_channels_path, params: { channel: { name: "payroll", private: "1" }, member_ids: [ @member.id, @user.id ] }, as: :json
    end
    channel = @organization.channels.find_by!(name: "payroll")
    @created_objects << channel
    event = member_events.last
    assert_equal [ "channel_member_added", @user, channel ], [ event.action, event.actor, event.target ]
    assert_equal({ "channel_name" => "payroll", "user_name" => "Audit Member", "user_id" => @member.id, "self" => false }, event.metadata)
  end

  test "leaving a private channel writes channel_member_removed with self" do
    channel = create_private_channel("finance")
    @member.ensure_membership_in(channel)
    log_in_as @member
    assert_one_event("channel_member_removed", actor: @member, target: channel,
      metadata: { channel_name: "finance", user_name: "Audit Member", user_id: @member.id, self: true }) do
      delete leave_api_v1_channel_path(channel), as: :json
    end
    assert_response :success
    assert_not channel.channel_memberships.exists?(user: @member)
  end

  test "adding a bot to a private channel and removing it writes one event each with the bot's name" do
    channel = create_private_channel("finance")
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Ledger bot")
    bot.save!
    @created_objects << bot
    log_in_as @user
    assert_one_event("channel_member_added", actor: @user, target: channel,
      metadata: { user_name: "Ledger bot", user_id: bot.user_id, self: false }) do
      post "/api/v1/bots/#{bot.id}/channels", params: { channel_id: channel.id }, as: :json
    end
    assert_response :success

    assert_one_event("channel_member_removed", actor: @user, target: channel,
      metadata: { channel_name: "finance", user_name: "Ledger bot", user_id: bot.user_id, self: false }) do
      delete "/api/v1/bots/#{bot.id}/channels/#{channel.id}", as: :json
    end
    assert_response :success
  end

  test "an @mention that adds someone to a private channel writes channel_member_added for the sender" do
    channel = create_private_channel("finance")
    log_in_as @user
    content = "<div><span class=\"mention\">@Audit Member</span> please look</div>"
    assert_one_event("channel_member_added", actor: @user, target: channel,
      metadata: { channel_name: "finance", user_name: "Audit Member", user_id: @member.id, self: false }) do
      post "/api/v1/channels/#{channel.id}/messages", params: { message: { content: content } }, as: :json
    end
    assert_response :success
    assert channel.channel_memberships.exists?(user: @member)
  end

  test "joining, adding people to and leaving a public channel write nothing" do
    channel = create_channel("lobby")
    @user.ensure_membership_in(channel)
    bot = Bot.build_for(organization: @organization, created_by: @user, name: "Lobby bot")
    bot.save!
    @created_objects << bot
    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      patch api_v1_channel_path(channel), params: { member_ids: [ @member.id ] }, as: :json
      post "/api/v1/bots/#{bot.id}/channels", params: { channel_id: channel.id }, as: :json
      delete "/api/v1/bots/#{bot.id}/channels/#{channel.id}", as: :json
      delete leave_api_v1_channel_path(channel), as: :json
      post join_api_v1_channel_path(channel), as: :json
      post "/api/v1/channels/#{channel.id}/messages",
        params: { message: { content: "<div><span class=\"mention\">@Audit Outsider</span> hi</div>" } }, as: :json
    end
    assert_response :success
  end

  test "member events are in the channels kind" do
    channel = create_private_channel("finance")
    AuditEvent.record_channel_membership!("channel_member_added", channel: channel, actor: @user, user: @member)
    assert_includes @organization.audit_events.filtered(kind: "channels").pluck(:action), "channel_member_added"
    assert_empty @organization.audit_events.filtered(kind: "membership").where(action: "channel_member_added")
  end

  # Settings: the organization's name and icon (PCORE-312)

  def rename_organization(name)
    patch organization_organization_settings_details_path(@organization), params: { organization: { name: name } }, as: :json
  end

  test "renaming the organization writes organization_renamed with from and to, and the same name writes nothing" do
    log_in_as @user
    assert_one_event("organization_renamed", actor: @user, target: nil, metadata: { from: "Audit Org", to: "Audit Org Renamed" }) do
      rename_organization("Audit Org Renamed")
    end
    assert_response :success
    assert_equal "Audit Org Renamed", @organization.reload.name
    assert_includes AuditEvent::KINDS["settings"], "organization_renamed"

    assert_no_difference -> { @organization.audit_events.count } do
      rename_organization("Audit Org Renamed")
    end
    assert_response :success

    # A rejected name changes nothing and writes nothing
    assert_no_difference -> { @organization.audit_events.count } do
      rename_organization("")
    end
    assert_response :unprocessable_entity
  end

  test "a member's rename is refused and writes nothing" do
    log_in_as @member
    assert_no_difference -> { AuditEvent.count } do
      rename_organization("Taken Over")
    end
    assert_response :forbidden
    assert_equal "Audit Org", @organization.reload.name
  end

  test "uploading an icon writes organization_icon_changed without the file, through the API and the settings page" do
    log_in_as @user
    assert_one_event("organization_icon_changed", actor: @user, target: nil, metadata: { removed: false }) do
      post "/api/v1/organizations/#{@organization.id}/icon",
        params: { icon: fixture_file_upload("avatar.png", "image/png") }, headers: { "Accept" => "application/json" }
    end
    assert_response :success
    assert_equal({ "removed" => false }, last_event.metadata)

    assert_one_event("organization_icon_changed", actor: @user, target: nil, metadata: { removed: false }) do
      post organization_organization_settings_icon_upload_path(@organization),
        params: { icon: fixture_file_upload("avatar.png", "image/png") }, headers: { "Accept" => "application/json" }
    end
    assert_response :success
    assert_not_includes last_event.metadata.to_json, "avatar"
    assert_includes AuditEvent::KINDS["settings"], "organization_icon_changed"
  end

  test "a member's icon upload, or one without a file, writes nothing" do
    log_in_as @member
    assert_no_difference -> { AuditEvent.count } do
      post "/api/v1/organizations/#{@organization.id}/icon",
        params: { icon: fixture_file_upload("avatar.png", "image/png") }, headers: { "Accept" => "application/json" }
    end
    assert_response :forbidden

    log_in_as @user
    assert_no_difference -> { AuditEvent.count } do
      post "/api/v1/organizations/#{@organization.id}/icon", headers: { "Accept" => "application/json" }
    end
    assert_response :unprocessable_entity
  end

  # Reading

  test "owners read the log newest first, with actor, target and time" do
    AuditEvent.record!(organization: @organization, actor: @user, action: "member_removed", target: @outsider)
    channel = create_channel("old-name")
    AuditEvent.record!(organization: @organization, actor: @user, action: "channel_archived", target: channel, metadata: { name: "old-name" })
    channel.update!(name: "new-name")

    log_in_as @user
    get api_v1_audit_events_path, as: :json
    assert_response :success
    events = response.parsed_body["audit_events"]
    assert_equal %w[channel_archived member_removed], events.map { |e| e["action"] }
    assert_equal({ "id" => @user.id, "name" => "Audit Owner" }, events.first["actor"])
    # The name the channel had at the time
    assert_equal({ "type" => "Channel", "id" => channel.id, "name" => "old-name" }, events.first["target"])
    assert_equal "Audit Outsider", events.second["target"]["name"]
    assert events.first["created_at"].present?
    assert_equal false, response.parsed_body["has_more"]
  end

  test "pages with the before cursor" do
    now = Time.current
    events = 55.times.map do |i|
      AuditEvent.create!(organization: @organization, actor: @user, action: "member_left", target: @user, created_at: now - i.minutes)
    end

    log_in_as @user
    get api_v1_audit_events_path, as: :json
    body = response.parsed_body
    assert_equal 50, body["audit_events"].length
    assert body["has_more"]
    assert_equal events.first.id, body["audit_events"].first["id"]

    get api_v1_audit_events_path, params: { before: body["next_before"] }, as: :json
    older = response.parsed_body
    assert_equal events.last(5).map(&:id), older["audit_events"].map { |e| e["id"] }
    assert_not older["has_more"]

    get api_v1_audit_events_path, params: { before: "nonsense" }, as: :json
    assert_response :bad_request
  end

  test "members get 403 and the settings page sends them away" do
    log_in_as @member
    get api_v1_audit_events_path, as: :json
    assert_response :forbidden

    get organization_organization_settings_audit_log_path(@organization)
    assert_response :redirect
  end

  test "an owner only sees their own organization's events" do
    other = Organization.create!(name: "Other Audit Org")
    @created_objects << other
    OrganizationMembership.create!(user: @outsider, organization: other, role: "owner")
    AuditEvent.record!(organization: @organization, actor: @user, action: "member_removed", target: @member)

    log_in_as @outsider
    get api_v1_audit_events_path, as: :json
    assert_response :success
    assert_empty response.parsed_body["audit_events"]
  end

  test "the owner export includes the audit log" do
    AuditEvent.record!(organization: @organization, actor: @user, action: "member_removed", target: @member)
    export = OrganizationExport.new(organization: @organization, user: @user, base_url: "http://example.com").as_json
    assert_equal [ "member_removed" ], export[:audit_events].map { |e| e[:action] }
    assert_equal "Audit Owner", export[:audit_events].first[:actor][:name]
  end

  # PCORE-311: from and to, whole days in UTC

  # Events at the edges of Oct 1, 2 and 3 (UTC), newest first
  def record_three_days
    [
      Time.utc(2026, 10, 3, 0, 0, 0),
      Time.utc(2026, 10, 2, 23, 59, 59),
      Time.utc(2026, 10, 2, 0, 0, 0),
      Time.utc(2026, 10, 1, 23, 59, 59)
    ].map do |time|
      AuditEvent.create!(organization: @organization, actor: @user, action: "member_removed", target: @member, created_at: time)
    end
  end

  def json_ids
    response.parsed_body["audit_events"].map { |e| e["id"] }
  end

  def csv_times
    response.body.delete_prefix("\uFEFF").split("\r\n").drop(1).map { |line| line.split(",").first }
  end

  test "from and to narrow the JSON and the CSV to whole UTC days, inclusive" do
    oct3, oct2_late, oct2_early, oct1 = record_three_days

    log_in_as @user
    get api_v1_audit_events_path, params: { from: "2026-10-02", to: "2026-10-02" }, as: :json
    assert_response :success
    assert_equal [ oct2_late.id, oct2_early.id ], json_ids

    get api_v1_audit_events_path, params: { from: "2026-10-02" }, as: :json
    assert_equal [ oct3.id, oct2_late.id, oct2_early.id ], json_ids

    get api_v1_audit_events_path, params: { to: "2026-10-02" }, as: :json
    assert_equal [ oct2_late.id, oct2_early.id, oct1.id ], json_ids

    get api_v1_audit_events_path, params: { from: "", to: "" }, as: :json
    assert_equal 4, json_ids.length

    # Each download is itself an event, today, so after the JSON
    get "/api/v1/audit_events.csv", params: { from: "2026-10-02", to: "2026-10-02" }
    assert_response :success
    assert_equal %w[2026-10-02T23:59:59Z 2026-10-02T00:00:00Z], csv_times

    get "/api/v1/audit_events.csv", params: { to: "2026-10-01" }
    assert_equal %w[2026-10-01T23:59:59Z], csv_times

    get "/api/v1/audit_events.csv", params: { from: "2026-10-03" }
    assert_equal "2026-10-03T00:00:00Z", csv_times.last
    assert_equal %w[audit_log_exported audit_log_exported member_removed],
      response.body.split("\r\n").drop(1).map { |line| line.split(",")[3] }
  end

  test "an invalid date or a reversed range is a 422, for JSON and CSV" do
    log_in_as @user
    [
      { from: "yesterday" }, { to: "2026-02-30" }, { from: "20261001" }, { to: "2026-10-1" },
      { from: "2026-10-03", to: "2026-10-02" }
    ].each do |params|
      get api_v1_audit_events_path, params: params, as: :json
      assert_response :unprocessable_entity, params.inspect
      assert_equal "Invalid date", response.parsed_body["error"]

      assert_no_difference -> { @organization.audit_events.where(action: "audit_log_exported").count } do
        get "/api/v1/audit_events.csv", params: params
      end
      assert_response :unprocessable_entity, params.inspect
    end
  end

  test "the export event records the date range" do
    record_three_days

    log_in_as @user
    get "/api/v1/audit_events.csv", params: { from: "2026-10-02", to: "2026-10-03" }
    assert_equal({ "format" => "csv", "rows" => 3, "filters" => { "from" => "2026-10-02", "to" => "2026-10-03" } },
      last_event.metadata)

    get "/api/v1/audit_events.csv", params: { kind: "membership", to: "2026-10-01" }
    assert_equal({ "format" => "csv", "rows" => 1, "filters" => { "kind" => "membership", "to" => "2026-10-01" } },
      last_event.metadata)
  end

  test "the cursor pages inside the date range" do
    start = Time.utc(2026, 10, 2, 23, 0, 0)
    inside = 55.times.map do |i|
      AuditEvent.create!(organization: @organization, actor: @user, action: "member_left", target: @user, created_at: start - i.minutes)
    end
    AuditEvent.create!(organization: @organization, actor: @user, action: "member_left", target: @user, created_at: Time.utc(2026, 10, 1, 23, 0, 0))
    AuditEvent.create!(organization: @organization, actor: @user, action: "member_left", target: @user, created_at: Time.utc(2026, 10, 3, 1, 0, 0))

    log_in_as @user
    get api_v1_audit_events_path, params: { from: "2026-10-02", to: "2026-10-02" }, as: :json
    body = response.parsed_body
    assert_equal inside.first(50).map(&:id), json_ids
    assert body["has_more"]

    get api_v1_audit_events_path, params: { from: "2026-10-02", to: "2026-10-02", before: body["next_before"] }, as: :json
    assert_equal inside.last(5).map(&:id), json_ids
    assert_not response.parsed_body["has_more"]
  end
end
