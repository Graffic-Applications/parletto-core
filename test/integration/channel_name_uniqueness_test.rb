require "test_helper"

# PCORE-121: creating or renaming a channel to a name already used in the same
# organization (ignoring case and spacing) is refused with 422. The same name
# in another organization is fine.
class ChannelNameUniquenessTest < ActionDispatch::IntegrationTest
  TAKEN = "Name is already used by another channel in this organization".freeze

  def setup
    @created_objects = []
    @user = create_user("name-unique-owner@example.com", "Org Owner")
    @organization = create_organization("Name Unique Org")
    @existing = create_channel("Release Planning")
    @secret = Channel.create!(name: "Secret Plans", kind: :private_channel,
      organization: @organization, created_by: @user)
    @created_objects << @secret
    @mine = create_channel("mine")
    ChannelMembership.create!(user: @user, channel: @mine)
  end

  def create_named(name)
    post api_v1_channels_path, params: { channel: { name: name } }, as: :json
  end

  def rename(channel, name)
    patch "/api/v1/channels/#{channel.id}", params: { channel: { name: name } }, as: :json
  end

  test "creating a channel with a taken name returns 422 and creates nothing" do
    log_in_as @user

    [ "Release Planning", "release planning", "  RELEASE   PLANNING " ].each do |name|
      assert_no_difference -> { Channel.count } do
        create_named(name)
      end
      assert_response :unprocessable_entity
      assert_equal [ TAKEN ], response.parsed_body["errors"]
    end
  end

  test "a private channel's name is taken too, even though search leaves it out" do
    log_in_as @user
    create_named("secret plans")

    assert_response :unprocessable_entity
    assert_equal [ TAKEN ], response.parsed_body["errors"]
  end

  test "renaming to a taken name returns 422 and keeps the old name" do
    log_in_as @user
    rename(@mine, "release PLANNING")

    assert_response :unprocessable_entity
    assert_equal [ TAKEN ], response.parsed_body["errors"]
    assert_equal "mine", @mine.reload.name
  end

  test "a new name is squished before it is saved" do
    log_in_as @user
    rename(@mine, "  Launch    planning ")

    assert_response :success
    assert_equal "Launch planning", @mine.reload.name
    assert_equal "Launch planning", response.parsed_body.dig("channel", "name")
  end

  test "the same name is allowed in another organization" do
    other_owner = create_user("name-unique-other@example.com", "Other Owner")
    other_org = Organization.create!(name: "Other Name Unique Org")
    @created_objects << other_org
    @created_objects << OrganizationMembership.create!(user: other_owner, organization: other_org, role: "owner")
    @created_objects.concat(other_org.channels.to_a)

    log_in_as other_owner
    create_named("Release Planning")

    assert_response :success
    channel = Channel.find(response.parsed_body.dig("channel", "id"))
    @created_objects << channel
    assert_equal other_org, channel.organization
    assert_equal "Release Planning", channel.name
  end
end
