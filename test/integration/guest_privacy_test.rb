require "test_helper"

# PCORE-267: the org-wide surfaces left after PCORE-252 and PCORE-262. A guest
# learns about the people they share a channel with and nobody else; a full
# member still sees the whole organization.
class GuestPrivacyTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("privacy-owner@example.com", "Olive Owner")
    @organization = create_organization("Privacy Org")
    @member = create_user("privacy-member@example.com", "Mia Member")
    @colleague = create_user("privacy-colleague@example.com", "Carl Colleague")
    @guest = create_user("privacy-guest@example.com", "Gail Guest")
    [ @member, @colleague ].each do |user|
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
    end
    OrganizationMembership.create!(user: @guest, organization: @organization, role: "guest")

    @shared = create_channel("client-project")
    [ @user, @member, @guest ].each { |user| user.ensure_membership_in(@shared) }
    @internal = create_channel("internal-roadmap")
    [ @user, @colleague ].each { |user| user.ensure_membership_in(@internal) }

    @group = UserGroup.create!(organization: @organization, handle: "designers", name: "Design team")
    @group.member_ids = [ @member.id, @colleague.id ]
  end

  def json_get(path)
    get path, as: :json
    assert_response :success
    response.parsed_body
  end

  # User groups

  test "a guest lists groups with only the members they share a channel with" do
    log_in_as @guest
    group = json_get("/api/v1/user_groups")["user_groups"].find { |g| g["handle"] == "designers" }
    assert_equal [ @member.id ], group["member_ids"]
    assert_equal 1, group["member_count"]

    log_in_as @member
    group = json_get("/api/v1/user_groups")["user_groups"].find { |g| g["handle"] == "designers" }
    assert_equal [ @member.id, @colleague.id ].sort, group["member_ids"]
    assert_equal 2, group["member_count"]
  end

  test "a guest can't create, edit or delete a group" do
    log_in_as @guest

    assert_no_difference "UserGroup.count" do
      post "/api/v1/user_groups", params: { user_group: { handle: "spies", name: "Spies", member_ids: [ @colleague.id ] } }, as: :json
    end
    assert_response :forbidden
    assert_equal "Guests can't do that", response.parsed_body["error"]

    patch "/api/v1/user_groups/#{@group.id}", params: { user_group: { member_ids: [ @guest.id ] } }, as: :json
    assert_response :forbidden
    assert_equal [ @member.id, @colleague.id ].sort, @group.reload.user_ids.sort

    delete "/api/v1/user_groups/#{@group.id}", as: :json
    assert_response :forbidden
    assert UserGroup.exists?(@group.id)
  end

  test "a guest's @group notifies only members of the channel, never people outside it" do
    message = MessageCreationService.create(params: { content: "<div>@designers can you look?</div>" },
      user: @guest, channel: @shared, organization: @organization)

    assert message.persisted?
    assert_equal [ @member.id ], message.mentions.pluck(:user_id)
    assert_not @shared.channel_memberships.exists?(user: @colleague)
  end

  # Custom emoji

  test "a guest doesn't learn who added an emoji unless they share a channel" do
    CustomEmoji.create!(organization: @organization, name: "shipit", created_by: @colleague)
    CustomEmoji.create!(organization: @organization, name: "party", created_by: @member)

    log_in_as @guest
    creators = json_get("/api/v1/custom_emojis")["custom_emojis"].to_h { |e| [ e["name"], e["created_by"] ] }
    assert_nil creators["shipit"]
    assert_equal({ "id" => @member.id, "name" => "Mia Member" }, creators["party"])
    assert_not_includes response.body, "Carl Colleague"

    log_in_as @member
    creators = json_get("/api/v1/custom_emojis")["custom_emojis"].to_h { |e| [ e["name"], e["created_by"] ] }
    assert_equal({ "id" => @colleague.id, "name" => "Carl Colleague" }, creators["shipit"])
  end
end
