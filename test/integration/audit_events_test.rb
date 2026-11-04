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
    assert_equal target, event.target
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
end
