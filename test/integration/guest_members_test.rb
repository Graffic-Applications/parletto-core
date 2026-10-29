require "test_helper"

# PCORE-252: a guest sees and joins only the channels they were added to, DMs
# only people they share a channel with, and can't create channels, invite
# people or browse the organization's other members. Org-wide fanout
# (General, default channels, @name mentions) never pulls them in.
class GuestMembersTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("guest-owner@example.com", "Olive Owner")
    @organization = create_organization("Guest Org")
    @member = create_user("guest-member@example.com", "Mia Member")
    @colleague = create_user("guest-colleague@example.com", "Carl Colleague")
    @guest = create_user("guest-guest@example.com", "Gail Guest")
    [ @member, @colleague ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")
    @general = @organization.channels.find_by!(name: "General")

    @shared = create_channel("client-project")
    [ @user, @member, @guest ].each { |user| user.ensure_membership_in(@shared) }
    @open = create_channel("internal-roadmap")
    [ @user, @colleague ].each { |user| user.ensure_membership_in(@open) }

    post_message(@shared, @member, "pineapple plan for the client")
    post_message(@open, @colleague, "pineapple budget, internal only")
  end

  def post_message(channel, user, html)
    MessageCreationService.create(params: { content: "<div>#{html}</div>" }, user: user,
      channel: channel, organization: @organization)
  end

  def json_get(path, params = {})
    get path, params: params, as: :json
    assert_response :success
    response.parsed_body
  end

  # Membership

  test "a new guest joins neither General nor the default channels" do
    @open.update!(default_for_new_members: true)
    newcomer = create_user("guest-newcomer@example.com", "Nina Newcomer")
    OrganizationMembership.create!(user: newcomer, organization: @organization, role: "guest")

    assert_empty newcomer.channel_memberships
  end

  test "becoming a guest leaves General and the default channels and keeps the rest" do
    @open.update!(default_for_new_members: true)
    membership = @colleague.organization_membership_for(@organization)
    assert @colleague.channel_memberships.exists?(channel: @general)

    membership.update!(role: "guest")

    assert_not @colleague.channel_memberships.exists?(channel: @general)
    assert_not @colleague.channel_memberships.exists?(channel: @open)

    @colleague.ensure_membership_in(@shared)
    membership.update!(role: "member")
    assert @colleague.channel_memberships.exists?(channel: @general)
    assert @colleague.channel_memberships.exists?(channel: @shared)
  end

  test "an owner sets the guest role in Settings, and the last owner can't become a guest" do
    log_in_as @user
    patch "/api/v1/organizations/#{@organization.id}/members/#{@colleague.id}", params: { role: "guest" }, as: :json
    assert_response :success
    assert_equal "guest", @colleague.organization_membership_for(@organization).role
    assert_equal "Carl Colleague is now a guest.", response.parsed_body["message"]

    patch "/api/v1/organizations/#{@organization.id}/members/#{@user.id}", params: { role: "guest" }, as: :json
    assert_response :unprocessable_entity
    assert_equal "owner", @user.organization_membership_for(@organization).role
  end

  test "the members list and the user popover carry the Guest badge" do
    log_in_as @user
    members = json_get("/api/v1/organizations/#{@organization.id}/members")["members"]
    assert_equal "guest", members.find { |m| m["id"] == @guest.id }["role"]

    people = json_get("/api/v1/people")["people"]
    assert_equal [ @guest.id ], people.select { |p| p["guest"] }.map { |p| p["id"] }

    post_message(@shared, @guest, "hello from the guest")
    messages = json_get("/api/v1/channels/#{@shared.id}/messages")["messages"]
    authors = messages.to_h { |m| [ m["user"]["id"], m["user"]["guest"] ] }
    assert_equal true, authors[@guest.id]
    assert_equal false, authors[@member.id]
  end

  # Channels

  test "the channel browser lists only the guest's channels" do
    log_in_as @guest
    names = json_get("/api/v1/channels/search")["channels"].map { |c| c["name"] }
    assert_equal [ "client-project" ], names

    log_in_as @member
    names = json_get("/api/v1/channels/search")["channels"].map { |c| c["name"] }
    assert_includes names, "internal-roadmap"
  end

  test "a guest can't join a public channel by id" do
    log_in_as @guest
    post "/api/v1/channels/#{@open.id}/join", as: :json
    assert_response :forbidden
    assert_not @guest.channel_memberships.exists?(channel: @open)

    post "/api/v1/channels/#{@general.id}/join", as: :json
    assert_response :forbidden

    post "/api/v1/channels/#{@shared.id}/join", as: :json
    assert_response :success
  end

  test "a guest can't read an unshared public channel or its messages" do
    log_in_as @guest
    get "/api/v1/channels/#{@open.id}", as: :json
    assert_response :not_found
    get "/api/v1/channels/#{@open.id}/messages", as: :json
    assert_response :not_found
    patch "/api/v1/channels/#{@open.id}/star", params: { starred: true }, as: :json
    assert_response :not_found

    get "/api/v1/channels/#{@shared.id}", as: :json
    assert_response :success
  end

  test "a guest can't create a channel or add people to one" do
    log_in_as @guest
    assert_no_difference -> { Channel.count } do
      post "/api/v1/channels", params: { channel: { name: "guest-room" } }, as: :json
    end
    assert_response :forbidden

    patch "/api/v1/channels/#{@shared.id}", params: { member_ids: [ @colleague.id ] }, as: :json
    assert_response :forbidden
    assert_not @colleague.channel_memberships.exists?(channel: @shared)
  end

  test "a guest can't invite people or create invite links" do
    log_in_as @guest
    post "/api/v1/organizations/#{@organization.id}/invite_member",
      params: { organization_invitation: { email: "friend@example.com" } }, as: :json
    assert_response :forbidden
    post "/api/v1/join_links", params: { join_link: { expires_in: "7d" } }, as: :json
    assert_response :forbidden
    assert_not @organization.join_links.exists?
  end

  # People and DMs

  test "a guest DMs only people they share a channel with" do
    log_in_as @guest
    names = json_get("/api/v1/channels/dm_members").map { |m| m["name"] }
    assert_equal [ "Mia Member", "Olive Owner" ], names

    post "/api/v1/channels/create_dm", params: { member_ids: [ @colleague.id ] }, as: :json
    assert_response :forbidden
    post "/api/v1/channels/create_dm", params: { member_ids: [ @member.id, @colleague.id ] }, as: :json
    assert_response :forbidden

    post "/api/v1/channels/create_dm", params: { member_ids: [ @member.id ] }, as: :json
    assert_response :success
  end

  test "the people directory shows a guest only shared-channel members, without emails" do
    log_in_as @guest
    body = json_get("/api/v1/people")
    assert_equal [ "Gail Guest", "Mia Member", "Olive Owner" ], body["people"].map { |p| p["name"] }
    body["people"].each { |person| assert_not person.key?("email"), person.inspect }
    assert_not_includes response.body, @colleague.email

    assert_empty json_get("/api/v1/people", q: "carl")["people"]
  end

  test "a member's people directory and DM picker still list everyone, guests included" do
    log_in_as @member
    names = json_get("/api/v1/people")["people"].map { |p| p["name"] }
    assert_equal [ "Carl Colleague", "Gail Guest", "Mia Member", "Olive Owner" ], names
    assert_includes json_get("/api/v1/channels/dm_members").map { |m| m["name"] }, "Gail Guest"
  end

  # Search and dashboard

  test "search returns a guest only messages from their channels" do
    log_in_as @guest
    excerpts = json_get("/api/v1/messages/search", q: "pineapple")["messages"].map { |m| m["excerpt"] }
    assert_equal [ "pineapple plan for the client" ], excerpts

    filters = json_get("/api/v1/messages/search", q: "in:internal-roadmap pineapple")
    assert_empty filters["messages"]
    assert_nil filters["filters"]["channel"]["id"]

    log_in_as @member
    count = json_get("/api/v1/messages/search", q: "pineapple")["messages"].size
    assert_equal 1, count, "the member isn't in internal-roadmap either"
    log_in_as @colleague
    assert_equal 1, json_get("/api/v1/messages/search", q: "pineapple")["messages"].size
  end

  test "an @mention doesn't pull a guest into a channel, and the dashboard shows only their channels" do
    post_message(@open, @colleague, "<span>@Gail Guest</span> can you see this?")
    post_message(@open, @colleague, "@channel heads up")
    assert_not @guest.channel_memberships.exists?(channel: @open)
    assert_not @guest.mentions.exists?

    post_message(@shared, @member, "<span>@Gail Guest</span> welcome")
    assert_equal 1, @guest.mentions.count

    log_in_as @guest
    body = json_get("/api/v1/dashboard")
    assert_equal [ @shared.id ], body["recent_mentions"].map { |m| m["channel"]["id"] }
    assert_equal [ @shared.id ], body["unread_channels"].map { |c| c["id"] }
  end

  test "live events of an unshared public channel don't reach a guest" do
    assert_not_includes @open.broadcast_recipients, @guest
    assert_includes @open.broadcast_recipients, @member
    assert_includes @shared.broadcast_recipients, @guest
  end
end
