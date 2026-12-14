require "test_helper"

# A message that arrives live carries the sender's photo_url, the same one
# the REST JSON has, so its avatar shows without a reload (PCORE-604).
class LiveMessagePhotoUrlTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("live-photo-me@example.com", "Photo Me")
    @sender = create_user("live-photo-sender@example.com", "Photo Sender")
    @organization = create_organization("Live Photo Org")
    OrganizationMembership.create!(user: @sender, organization: @organization, role: "member")
    @channel = create_channel("live-photo-room")
    [ @user, @sender ].each { |user| ChannelMembership.create!(user: user, channel: @channel) }
    @sender.photo.attach(io: file_fixture("avatar.png").open, filename: "avatar.png", content_type: "image/png")
    log_in_as @user
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def live_message(deliveries, type)
    _, payload = deliveries.find { |user_id, payload| user_id == @user.id && payload[:type] == type }
    assert payload, "no #{type} for the viewer"
    payload[:message]
  end

  def rest_photo_url(message)
    get "/api/v1/channels/#{@channel.id}/messages", as: :json
    assert_response :success
    response.parsed_body["messages"].find { |m| m["id"] == message.id }.dig("user", "photo_url")
  end

  test "a new message's broadcast has the sender's photo_url" do
    message = nil
    deliveries = record_deliveries do
      message = MessageCreationService.create(params: { content: "<div>Hi</div>" }, user: @sender,
        channel: @channel, organization: @organization)
    end

    photo_url = live_message(deliveries, "new_message")[:user][:photo_url]
    assert_predicate photo_url, :present?
    assert_equal rest_photo_url(message), photo_url
  end

  test "an also-in-channel reply's broadcast has the sender's photo_url" do
    root = MessageCreationService.create(params: { content: "<div>Root</div>" }, user: @user,
      channel: @channel, organization: @organization)
    reply = nil
    deliveries = record_deliveries do
      reply = ThreadReplyService.create(message: Message.new(content: "<div>Also here</div>", also_in_channel: true),
        user: @sender, channel: @channel, root_message: root, organization: @organization).message
    end

    photo_url = live_message(deliveries, "channel_reply")[:user][:photo_url]
    assert_predicate photo_url, :present?
    assert_equal rest_photo_url(reply), photo_url
  end

  test "a sender without a photo has a nil photo_url" do
    @sender.photo.purge
    deliveries = record_deliveries do
      MessageCreationService.create(params: { content: "<div>Hi</div>" }, user: @sender,
        channel: @channel, organization: @organization)
    end

    user = live_message(deliveries, "new_message")[:user]
    assert user.key?(:photo_url)
    assert_nil user[:photo_url]
  end
end
