require "test_helper"
require "minitest/mock"

# Reactions, pins and bookmarks in a public channel tell the whole
# organization. Beyond MessageNotificationService.inline_recipient_limit the
# telling runs in ChannelFanoutJob, which sends what the request would have
# (PCORE-500).
class ReactionPinBookmarkFanoutTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("rpb-me@example.com", "RPB Sender")
    @organization = create_organization("RPB Org")
    @channel = create_channel("rpb")
    ChannelMembership.create!(user: @user, channel: @channel)
    @message = Message.create!(user: @user, channel: @channel, content: "React to me")
    4.times do |index|
      person = create_user("rpb-#{index}@example.com", "RPB Person #{index}")
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      # Half of them only see it as a public channel
      ChannelMembership.create!(user: person, channel: @channel) if index.even?
    end
    @recipient_ids = @channel.broadcast_recipients.pluck(:id).sort
    log_in_as @user
  end

  teardown do
    MessageNotificationService.inline_recipient_limit = 100
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def react
    post "/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions", params: { emoji: "👍", action: "add" }, as: :json
  end

  def pin
    post "/api/v1/channels/#{@channel.id}/pins", params: { message_id: @message.id }, as: :json
  end

  def add_bookmark
    post "/api/v1/channels/#{@channel.id}/bookmarks", params: { title: "Docs", url: "https://example.com/docs" }, as: :json
  end

  # The request's broadcasts in the channel as it is, then after +undo+ the
  # same request's beyond the limit: none in the request, then the job's
  def inline_and_from_job(request, undo)
    inline = record_deliveries { request.() }
    assert_response :success
    undo.()

    MessageNotificationService.inline_recipient_limit = @recipient_ids.size - 1
    in_request = record_deliveries do
      assert_enqueued_with(job: ChannelFanoutJob) { request.() }
    end
    assert_response :success
    assert_empty in_request

    [ inline, record_deliveries { perform_enqueued_jobs(only: ChannelFanoutJob) } ]
  end

  {
    "a reaction" => [ "reaction_update", -> { react }, -> { Reaction.where(message: @message).destroy_all } ],
    "removing a reaction" => [ "reaction_update",
      -> { Reaction.create!(message: @message, user: @user, emoji: "👍") && delete("/api/v1/channels/#{@channel.id}/messages/#{@message.id}/reactions/#{ERB::Util.url_encode("👍")}", as: :json) },
      -> { } ],
    "a pin" => [ "pin_update", -> { pin }, -> { Pin.where(message: @message).delete_all } ],
    "an unpin" => [ "pin_update",
      -> { Pin.create!(message: @message, channel: @channel, pinned_by: @user) && delete("/api/v1/channels/#{@channel.id}/pins/#{@message.id}", as: :json) },
      -> { } ],
    "a new bookmark" => [ "bookmark_update", -> { add_bookmark }, -> { @channel.channel_bookmarks.delete_all } ]
  }.each do |label, (type, request, undo)|
    test "#{label} goes to everyone who can see the channel, and over the inline limit the job sends the same" do
      inline, from_job = inline_and_from_job(-> { instance_exec(&request) }, -> { instance_exec(&undo) })
      # A pin also posts its "pinned a message" line, a system_message that
      # fans out like the join line (JoinMessagesTest)
      inline, from_job = [ inline, from_job ].map { |sent| sent.reject { |_, payload| payload[:type] == "system_message" } }

      assert_equal @recipient_ids, inline.map(&:first).sort
      assert_equal [ type ], inline.map { |_, payload| payload[:type] }.uniq
      assert_equal inline, from_job
    end
  end

  test "a reaction's update carries who reacted" do
    deliveries = record_deliveries { react }
    assert_equal [ { emoji: "👍", users: [ { id: @user.id, name: @user.name } ] } ], deliveries.first.last[:reactions]
  end

  test "editing and removing a bookmark go out from the job over the limit" do
    bookmark = @channel.channel_bookmarks.create!(title: "Docs", url: "https://example.com/docs", created_by: @user)
    MessageNotificationService.inline_recipient_limit = 1

    assert_empty(record_deliveries do
      patch "/api/v1/channels/#{@channel.id}/bookmarks/#{bookmark.id}", params: { title: "New docs" }, as: :json
      assert_response :success
      delete "/api/v1/channels/#{@channel.id}/bookmarks/#{bookmark.id}", as: :json
      assert_response :success
    end)
    assert_enqueued_jobs 2, only: ChannelFanoutJob
  end

  test "deleting a pinned message unpins it from the job over the limit" do
    Pin.create!(message: @message, channel: @channel, pinned_by: @user)
    MessageNotificationService.inline_recipient_limit = 1

    delete "/api/v1/channels/#{@channel.id}/messages/#{@message.id}", as: :json
    assert_response :success

    from_job = record_deliveries { perform_enqueued_jobs(only: ChannelFanoutJob) }
    assert_equal @recipient_ids, from_job.map(&:first).sort
    assert_equal [ { type: "pin_update", channel_id: @channel.id, message_id: @message.id, pinned: false, pin_count: 0 } ],
      from_job.map(&:last).uniq
  end

  # Solid Queue runs one job per key at a time, so a reaction waits for the
  # fan-out of the message it is on
  test "the job takes turns with the channel's message fan-outs" do
    assert_equal MessageFanoutJob.new(@message, @organization).concurrency_key,
      ChannelFanoutJob.new(@channel, { type: "bookmark_update", channel_id: @channel.id }).concurrency_key
  end
end
