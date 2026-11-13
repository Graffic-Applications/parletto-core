require "test_helper"

# PCORE-419: the top search box asks the channel search for include_private,
# which adds the private channels the user is in to the public ones. Private
# channels they are not in, other organizations' and deleted channels stay
# hidden; without the flag the channel browser still leaves private ones out.
class ChannelSearchIncludePrivateTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("search-private-owner@example.com", "Olive Owner")
    @member = create_user("search-private-member@example.com", "Mia Member")
    @organization = create_organization("Search Private Org")
    OrganizationMembership.create!(user: @member, organization: @organization, role: "member")
    @open = create_channel("project-open")
    @mine = Channel.create!(name: "project-mine", organization: @organization, created_by: @user, kind: :private_channel)
    @theirs = Channel.create!(name: "project-theirs", organization: @organization, created_by: @user, kind: :private_channel)
    @created_objects.push(@mine, @theirs)
    @member.ensure_membership_in(@mine)
    @user.ensure_membership_in(@theirs)
    @deleted = create_channel("project-gone")
    @deleted.update!(deleted_at: Time.current)

    other_org = Organization.create!(name: "Other Search Private Org")
    @created_objects << other_org
    @elsewhere = Channel.create!(name: "project-elsewhere", organization: other_org, created_by: @member)
    @created_objects << @elsewhere
    @member.ensure_membership_in(@elsewhere)
  end

  def channel_names(params)
    get "/api/v1/channels/search", params: params, as: :json
    assert_response :success
    response.parsed_body["channels"].map { |channel| channel["name"] }
  end

  test "include_private adds the private channels the user is in, and only those" do
    log_in_as @member

    names = channel_names(q: "project", include_private: "true")

    assert_equal [ "project-mine", "project-open" ], names.sort
  end

  test "without include_private no private channel is listed" do
    log_in_as @member

    assert_equal [ "project-open" ], channel_names(q: "project")
  end

  test "a private channel is marked as one the user is in" do
    log_in_as @member

    get "/api/v1/channels/search", params: { q: "mine", include_private: "true" }, as: :json
    channel = response.parsed_body["channels"].find { |c| c["id"] == @mine.id }

    assert_equal "private_channel", channel["kind"]
    assert channel["is_member"]
  end
end
