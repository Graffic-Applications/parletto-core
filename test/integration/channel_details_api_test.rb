require "test_helper"

# What the channel details sheet reads: the channel's About facts from
# GET /api/v1/channels/:id, and its Files tab from GET /api/v1/files with
# channel_id, which lists only channels the user can read.
class ChannelDetailsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    # The helpers make @user the organization owner and channel creator
    @user = create_user("details-api-me@example.com", "Details Me")
    @other = create_user("details-api-other@example.com", "Details Other")
    @organization = create_organization("Details Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("details-api-room")
    [ @user, @other ].each { |u| ChannelMembership.create!(user: u, channel: @channel) }
    log_in_as @user
  end

  def share(channel, filename, user: @other)
    blob = ActiveStorage::Blob.create_and_upload!(io: StringIO.new("data"), filename: filename,
      content_type: "image/png", key: "organizations/#{@organization.id}/files/#{SecureRandom.alphanumeric(28)}")
    Message.create!(user: user, channel: channel,
      content: %(<div>here<action-text-attachment sgid="#{blob.attachable_sgid}"></action-text-attachment></div>))
  end

  def filenames(channel)
    get api_v1_files_path(channel_id: channel.id), as: :json
    assert_response :success
    response.parsed_body["files"].map { |f| f["filename"] }
  end

  test "the channel's About facts: who created it, when and how many are in it" do
    get "/api/v1/channels/#{@channel.id}", as: :json

    assert_response :success
    channel = response.parsed_body["channel"]
    assert_equal({ "id" => @user.id, "name" => "Details Me" }, channel["created_by"])
    assert_equal @channel.created_at.to_i, Time.iso8601(channel["created_at"]).to_i
    assert_equal 2, channel["member_count"]

    ChannelMembership.where(user: @other, channel: @channel).destroy_all
    get "/api/v1/channels/#{@channel.id}", as: :json
    assert_equal 1, response.parsed_body["channel"]["member_count"]
  end

  test "the Files tab lists only that channel's or DM's files" do
    share(@channel, "room.png")
    dm = Channel.find_or_create_dm([ @user.id, @other.id ], @organization)
    share(dm, "dm.png")

    assert_equal [ "room.png" ], filenames(@channel)
    assert_equal [ "dm.png" ], filenames(dm)
  end

  test "a private channel the user isn't in lists nothing, and its page 404s" do
    closed = Channel.create!(name: "details-api-closed", organization: @organization, kind: :private_channel, created_by: @other)
    ChannelMembership.create!(user: @other, channel: closed)
    share(closed, "secret.png")

    assert_empty filenames(closed)
    get "/api/v1/channels/#{closed.id}", as: :json
    assert_response :not_found
  end
end
