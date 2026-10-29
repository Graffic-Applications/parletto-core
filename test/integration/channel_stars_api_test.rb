require "test_helper"

# PCORE-221: PATCH /api/v1/channels/:id/star stars or unstars a channel or DM
# for the current user, on their membership. Every channel in the channel
# lists says whether it is starred, and starred DMs are listed on top of the
# 5 most recent others.
class ChannelStarsApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("stars-api-me@example.com", "Stars Me")
    @other = create_user("stars-api-other@example.com", "Stars Other")
    @organization = create_organization("Stars Api Org")
    OrganizationMembership.create!(user: @other, organization: @organization, role: "member")
    @channel = create_channel("stars-api-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @other, channel: @channel)
    log_in_as @user
  end

  def star(channel, starred: true)
    patch "/api/v1/channels/#{channel.id}/star", params: { starred: starred }, as: :json
  end

  def listed(path = "/api/v1/channels")
    get path, as: :json
    response.parsed_body["channels"].to_h { |c| [ c["id"], c["starred"] ] }
  end

  test "a member stars and unstars a channel, for themselves only" do
    assert_equal false, listed[@channel.id]

    star(@channel)

    assert_response :success
    assert_equal({ "success" => true, "starred" => true, "sidebar_section_id" => nil }, response.parsed_body)
    starred_at = @user.channel_memberships.find_by(channel: @channel).starred_at
    assert_not_nil starred_at
    assert_nil @other.channel_memberships.find_by(channel: @channel).starred_at
    assert_equal true, listed[@channel.id]
    get "/api/v1/channels/#{@channel.id}", as: :json
    assert_equal true, response.parsed_body.dig("channel", "starred")

    # Starring again keeps the first star
    travel 1.minute do
      star(@channel)
    end
    assert_equal starred_at, @user.channel_memberships.find_by(channel: @channel).starred_at

    star(@channel, starred: false)

    assert_response :success
    assert_equal false, response.parsed_body["starred"]
    assert_nil @user.channel_memberships.find_by(channel: @channel).starred_at
    assert_equal false, listed[@channel.id]
  end

  test "a user cannot star a channel they are not a member of" do
    public_channel = create_channel("stars-api-not-mine")
    ChannelMembership.create!(user: @other, channel: public_channel)
    private_channel = Channel.create!(name: "stars-api-private", kind: :private_channel,
      organization: @organization, created_by: @other)
    @created_objects << private_channel
    ChannelMembership.create!(user: @other, channel: private_channel)

    star(public_channel)
    assert_response :forbidden

    # A private channel isn't even revealed
    star(private_channel)
    assert_response :not_found

    assert_not @user.channel_memberships.exists?(channel: [ public_channel, private_channel ])
    assert_equal 0, ChannelMembership.where.not(starred_at: nil).count
  end

  test "a starred DM is listed even when it isn't one of the 5 most recent" do
    people = 6.times.map do |i|
      person = create_user("stars-api-dm-#{i}@example.com", "Person #{i}")
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      person
    end
    dms = people.each_with_index.map do |person, i|
      dm = Channel.find_or_create_dm([ @user.id, person.id ], @organization)
      dm.update!(last_message_at: i.hours.ago)
      dm
    end
    oldest = dms.last

    assert_equal dms.first(5).map(&:id), listed("/api/v1/channels/direct_messages").keys

    star(oldest)
    assert_response :success

    dm_list = listed("/api/v1/channels/direct_messages")
    assert_equal dms.map(&:id), dm_list.keys
    assert_equal [ oldest.id ], dm_list.select { |_, starred| starred }.keys
  end
end
