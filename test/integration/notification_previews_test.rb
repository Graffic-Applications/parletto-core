require "test_helper"
require "minitest/mock"

# "Include a preview of the message in each notification" (PCORE-976): a
# member who turns it off gets in-app notifications (new_message, mention,
# thread_reply) with no message_preview and preview_hidden set, so the
# browser notification says who wrote and where. Everyone else's keep the
# text, and the message itself still comes along for the message list.
class NotificationPreviewsTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("previews-sender@example.com", "Pia Sender")
    @organization = create_organization("Previews Org")
    @channel = create_channel("previews-room")
    ChannelMembership.find_or_create_by!(user: @user, channel: @channel)
    @private, @open = [ "private", "open" ].map do |name|
      user = create_user("previews-#{name}@example.com", "Previews #{name.capitalize}")
      OrganizationMembership.create!(user: user, organization: @organization, role: "member")
      ChannelMembership.find_or_create_by!(user: user, channel: @channel)
      user
    end
    @private.update!(notification_previews: false)
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def payload_for(deliveries, user, type)
    deliveries.find { |id, payload| id == user.id && payload[:type] == type }&.last or flunk "no #{type} for #{user.name}"
  end

  def post_message(content, user: @user)
    MessageCreationService.create(params: { content: content }, user: user,
      channel: @channel, organization: @organization.reload)
  end

  def reply(root, content, user: @user)
    result = ThreadReplyService.create(message: Message.new(content: content), user: user, channel: @channel,
      root_message: root, organization: @organization)
    assert result.success
  end

  test "a new message reaches the member with previews off without its text" do
    deliveries = record_deliveries { post_message("<div>The door code is 0451</div>") }

    hidden = payload_for(deliveries, @private, "new_message")
    assert_nil hidden[:message_preview]
    assert_equal true, hidden[:preview_hidden]
    assert_equal "Pia Sender", hidden[:sender_name]
    assert_equal "previews-room", hidden[:channel_name]
    # The message list still gets the message
    assert_equal hidden[:message_id], hidden[:message][:id]

    shown = payload_for(deliveries, @open, "new_message")
    assert_equal "The door code is 0451", shown[:message_preview]
    assert_nil shown[:preview_hidden]
  end

  test "a mention reaches the member with previews off without its text" do
    deliveries = record_deliveries { post_message("<div>@channel the door code is 0451</div>") }

    hidden = payload_for(deliveries, @private, "mention")
    assert_nil hidden[:message_preview]
    assert hidden[:preview_hidden]
    assert_includes payload_for(deliveries, @open, "mention")[:message_preview], "0451"
  end

  test "a thread reply reaches the participant with previews off without its text" do
    root = Message.create!(user: @user, channel: @channel, content: "<div>Root</div>")
    [ @private, @open ].each { |user| reply(root, "<div>Following</div>", user: user) }

    deliveries = record_deliveries { reply(root, "<div>The door code is 0451</div>") }

    hidden = payload_for(deliveries, @private, "thread_reply")
    assert_nil hidden[:message_preview]
    assert hidden[:preview_hidden]
    assert_equal "The door code is 0451", payload_for(deliveries, @open, "thread_reply")[:message_preview]
  end
end
