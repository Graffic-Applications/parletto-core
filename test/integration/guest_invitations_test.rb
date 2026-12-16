require "test_helper"

# An owner invites someone straight in as a guest to chosen
# channels, so they never join as a full member: no General, no default
# channels, and no preview of the other public channels.
class GuestInvitationsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("ginv-owner@example.com", "Olive Owner")
    @organization = create_organization("Guest Invite Org")
    @member = create_user("ginv-member@example.com", "Mia Member")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @general = @organization.channels.find_by!(name: "General")

    @client = create_channel("client-project")
    @design = create_channel("design-review")
    @roadmap = create_channel("internal-roadmap")
    @roadmap.update!(default_for_new_members: true)
    @secret = Channel.create!(name: "owners-only", organization: @organization, created_by: @member, kind: :private_channel)
    @created_objects << @secret
    [ @client, @design, @roadmap ].each { |channel| @user.ensure_membership_in(channel) }
    @member.ensure_membership_in(@secret)
  end

  def invite(path: "/api/v1/organizations/#{@organization.id}/invite_member", **params)
    post path, params: { organization_invitation: params }, as: :json
  end

  def guest_invitation
    OrganizationInvitation.create!(organization: @organization, invited_by: @user, email: "ginv-guest@example.com",
      role: "guest", channel_ids: [ @client.id, @design.id ])
  end

  test "an owner invites a guest to chosen channels, which the members list and audit log show" do
    log_in_as @user
    assert_difference -> { @organization.audit_events.where(action: "member_invited").count }, 1 do
      invite(email: "ginv-guest@example.com", role: "guest", channel_ids: [ @client.id, @design.id ])
    end
    assert_response :success

    invitation = @organization.organization_invitations.find_by!(email: "ginv-guest@example.com")
    assert_equal "guest", invitation.role
    assert_equal [ @client.id, @design.id ].sort, invitation.channel_ids.sort

    event = @organization.audit_events.where(action: "member_invited").last
    assert_equal @user, event.actor
    assert_equal({ "email" => "ginv-guest@example.com", "role" => "guest",
      "channels" => [ { "name" => "client-project", "private" => false }, { "name" => "design-review", "private" => false } ] }, event.metadata)

    get "/api/v1/organizations/#{@organization.id}/members", as: :json
    pending = response.parsed_body["pending_invitations"].find { |i| i["email"] == "ginv-guest@example.com" }
    assert_equal "guest", pending["role"]
    assert_equal %w[client-project design-review], pending["channel_names"]
    choices = response.parsed_body["guest_channel_choices"].map { |c| c["name"] }
    assert_includes choices, "client-project"
    assert_not_includes choices, "owners-only", "a private channel the owner isn't in is not offered"
  end

  test "a member invitation still works and is audited" do
    log_in_as @user
    invite(email: "ginv-plain@example.com")
    assert_response :success
    invitation = @organization.organization_invitations.find_by!(email: "ginv-plain@example.com")
    assert_equal "member", invitation.role
    assert_empty invitation.channel_ids
    assert_equal({ "email" => "ginv-plain@example.com", "role" => "member" },
      @organization.audit_events.where(action: "member_invited").last.metadata)
  end

  test "a guest invitation needs channels the owner can see in this organization" do
    log_in_as @user
    other_org = Organization.create!(name: "Elsewhere")
    @created_objects << other_org
    other_channel = Channel.create!(name: "elsewhere", organization: other_org, created_by: @user)
    archived = create_channel("old-stuff")
    archived.update_columns(archived_at: Time.current)

    [ [], [ other_channel.id ], [ archived.id ], [ @secret.id ] ].each do |channel_ids|
      assert_no_difference -> { OrganizationInvitation.count } do
        invite(email: "ginv-bad@example.com", role: "guest", channel_ids: channel_ids)
      end
      assert_response :unprocessable_entity
    end

    invite(email: "ginv-bad@example.com", role: "owner")
    assert_response :unprocessable_entity
  end

  test "a non-owner can't create a guest invitation on any invite endpoint" do
    log_in_as @member
    [ "/api/v1/organizations/#{@organization.id}/invite_member",
      "/organizations/#{@organization.id}/settings/members/invite",
      "/organizations/#{@organization.id}/invitations" ].each do |path|
      assert_no_difference -> { OrganizationInvitation.count } do
        invite(path: path, email: "ginv-sneaky@example.com", role: "guest", channel_ids: [ @client.id ])
      end
      assert_response :forbidden
    end
  end

  test "signing up with a guest invitation joins only the chosen channels and can't preview the others" do
    invitation = guest_invitation

    post users_path, params: { invitation_token: invitation.token,
      user: { name: "Gail Guest", email: "ginv-guest@example.com", password: "parletto-demo-42", password_confirmation: "parletto-demo-42" } }
    guest = User.find_by!(email: "ginv-guest@example.com")
    @created_objects << guest

    assert invitation.reload.accepted?
    assert_equal "guest", guest.organization_membership_for(@organization).role
    assert_equal [ @client.id, @design.id ].sort, channel_ids(guest)
    event = @organization.audit_events.where(action: "member_joined", actor: guest).last
    assert_equal "guest", event.metadata["role"]

    get "/api/v1/channels", as: :json
    assert_response :success
    assert_equal %w[client-project design-review], response.parsed_body["channels"].map { |c| c["name"] }

    [ @general, @roadmap ].each do |channel|
      get "/api/v1/channels/#{channel.id}", as: :json
      assert_response :not_found
      get "/api/v1/channels/#{channel.id}/messages", as: :json
      assert_response :not_found
    end
    get "/api/v1/channels/#{@client.id}", as: :json
    assert_response :success
  end

  test "an existing user accepting a guest invitation joins as a guest" do
    invitation = guest_invitation
    existing = create_user("ginv-guest@example.com", "Gail Guest")

    log_in_as existing
    post accept_invitation_onboarding_organization_path(@organization), as: :json
    assert_response :success

    assert invitation.reload.accepted?
    assert existing.guest_of?(@organization)
    assert_equal [ @client.id, @design.id ].sort, channel_ids(existing)
    get "/api/v1/channels/#{@roadmap.id}", as: :json
    assert_response :not_found
  end

  test "a chosen channel archived before acceptance is skipped" do
    invitation = guest_invitation
    @design.update_columns(archived_at: Time.current)
    guest = create_user("ginv-guest@example.com", "Gail Guest")

    assert invitation.accept!(guest)
    assert_equal [ @client.id ], channel_ids(guest)
  end

  private

  # Their channels, without Parletto's welcome DM
  def channel_ids(user)
    user.channel_memberships.where(channel: Channel.non_direct).pluck(:channel_id).sort
  end
end
