require "test_helper"
require "minitest/mock"

# Replies, replies also sent to the channel, edits and deletions in a public
# channel tell the whole organization (PCORE-497, after PCORE-472 for new
# messages). Each takes a fixed number of queries however many people there
# are, beyond MessageNotificationService.inline_recipient_limit the telling
# runs in MessageFanoutJob, and the job sends what the request would have.
class ReplyEditDeleteFanoutTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("fanout-me@example.com", "Fanout Sender")
    @organization = create_organization("Fanout Org")
    @channel = create_channel("fanout")
    @elsewhere = create_channel("fanout-elsewhere")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @user, channel: @elsewhere)
    @root = Message.create!(user: @user, channel: @channel, content: "Thread root")
    @people = []
    log_in_as @user
  end

  teardown do
    MessageNotificationService.inline_recipient_limit = 100
  end

  # +count+ more people: every other one joins the channel, with a muted
  # thread for every fourth, and each has unread mentions elsewhere, so every
  # query the unread payloads can run does run
  def add_people(count)
    other_root = Message.create!(user: @user, channel: @elsewhere, content: "Thread for people")
    count.times do
      index = @people.size
      person = create_user("fanout-#{index}@example.com", "Fanout Person #{index}")
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      if index.even?
        ChannelMembership.create!(user: person, channel: @channel, last_read_at: 1.hour.ago)
        ThreadParticipation.create!(user: person, root_message: @root, muted: (index % 4).zero?)
      end
      ChannelMembership.create!(user: person, channel: @elsewhere, last_read_at: 1.hour.ago)
      ThreadParticipation.create!(user: person, root_message: other_root, last_read_at: 1.hour.ago)
      @people << person
    end
    @people.last(count).each do |person|
      MessageCreationService.create(params: { content: "<div>hey <span>@#{person.name}</span></div>" },
        user: @user, channel: @elsewhere, organization: @organization)
      ThreadReplyService.create(message: Message.new(content: "<div>reply <span>@#{person.name}</span></div>"),
        user: @user, channel: @elsewhere, root_message: other_root, organization: @organization)
    end
  end

  def mention(person)
    "<div>see <span>@#{person.name}</span></div>"
  end

  def queries_in
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] unless payload[:name].in?([ "SCHEMA", "TRANSACTION" ]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    assert_response :success
    queries
  end

  def reply(content, also_in_channel: false, root: @root)
    post "/api/v1/channels/#{@channel.id}/messages/#{root.id}/replies",
      params: { message: { content: content, also_in_channel: also_in_channel } }, as: :json
  end

  def own_message
    Message.create!(user: @user, channel: @channel, content: "Mine")
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  # The same people, with a mention of one of them, so the reply's badge and
  # new-follower paths run whatever the size
  def assert_same_queries_at_any_size(&request)
    add_people(4)
    queries_in { request.() }
    few = queries_in { request.() }.size

    add_people(12)
    many = queries_in { request.() }
    assert_equal few, many.size, many.join("\n")
  end

  test "a thread reply takes the same queries at any organization size" do
    assert_same_queries_at_any_size { reply(mention(@people.first)) }
  end

  test "a reply also sent to the channel takes the same queries at any organization size" do
    assert_same_queries_at_any_size { reply(mention(@people.first), also_in_channel: true) }
  end

  test "the first reply in a thread takes the same queries at any organization size" do
    assert_same_queries_at_any_size do
      root = Message.create!(user: @user, channel: @channel, content: "New root")
      reply(mention(@people.first), root: root)
    end
  end

  test "an edit and a deletion take the same queries at any organization size" do
    assert_same_queries_at_any_size do
      message = own_message
      patch "/api/v1/channels/#{@channel.id}/messages/#{message.id}", params: { message: { content: "Edited" } }, as: :json
    end
    assert_same_queries_at_any_size do
      message = own_message
      delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
    end
  end

  test "a reply and its deletion push the root's repliers" do
    add_people(2)
    other = @people.first
    Message.create!(user: other, channel: @channel, thread_root: @root, content: "Earlier")

    deliveries = record_deliveries { reply("mine") }
    mine = Message.find(response.parsed_body.dig("message", "id"))
    pushed = deliveries.select { |_, payload| payload[:type].in?(%w[own_thread_reply thread_reply]) }
    assert pushed.any?
    pushed.each { |_, payload| assert_equal [ @user.id, other.id ], payload[:repliers].map { |r| r[:id] } }

    deliveries = record_deliveries { delete "/api/v1/channels/#{@channel.id}/messages/#{mine.id}", as: :json }
    assert_response :success
    deletes = deliveries.select { |_, payload| payload[:type] == "message_delete" }
    assert deletes.any?
    deletes.each do |_, payload|
      assert_equal @root.id, payload[:root_message_id]
      assert_equal [ other.id ], payload[:repliers].map { |r| r[:id] }
    end
  end

  test "the first reply gives every channel member a participation that counts it" do
    add_people(6)
    members = @people.select { |person| @channel.channel_memberships.exists?(user: person) }
    root = Message.create!(user: members.first, channel: @channel, content: "Fresh root")
    reply("first!", root: root)
    assert_response :success

    participations = ThreadParticipation.where(root_message: root).pluck(:user_id, :unread_count, :muted).sort
    expected = [ [ @user.id, 0, false ], *members.map { |person| [ person.id, 1, false ] } ].sort
    assert_equal expected, participations
    # Not anyone outside the channel
    assert_empty (@people - members).map(&:id) & participations.map(&:first)
  end

  test "a reply also sent to the channel sends unread counts only to the channel's members" do
    add_people(4)
    members, previewers = @people.partition { |person| @channel.channel_memberships.exists?(user: person) }

    deliveries = record_deliveries { reply("to everyone", also_in_channel: true) }
    assert_response :success

    channel_replies = deliveries.select { |_, payload| payload[:type] == "channel_reply" }
    assert_equal [ @user, *@people ].map(&:id).sort, channel_replies.map(&:first).sort
    # Built once, the same for everyone
    assert_equal 1, channel_replies.map { |_, payload| payload[:message] }.uniq.size
    counts = deliveries.select { |_, payload| payload[:type] == "unread_counts" }
    assert_equal members.map(&:id).sort, counts.map(&:first).sort
    assert_empty previewers.map(&:id) & counts.map(&:first)
    counts.each { |user_id, payload| assert_equal User.find(user_id).unread_counts_payload, payload }
    members.each do |member|
      types = deliveries.select { |id, _| id == member.id }.map { |_, payload| payload[:type] }
      assert_equal types.index("channel_reply") + 1, types.index("unread_counts"), types.inspect
    end
  end

  # A muted one is notified, as mentions bypass mute, but their channel badge
  # stays as it was
  test "a mention in a thread-only reply counts on the badge of an unmuted follower and sends their counts" do
    add_people(4)
    follower = @people.find { |person| ThreadParticipation.exists?(user: person, root_message: @root, muted: false) }
    muted = @people.find { |person| ThreadParticipation.exists?(user: person, root_message: @root, muted: true) }
    membership = ChannelMembership.find_by!(user: follower, channel: @channel)
    muted_membership = ChannelMembership.find_by!(user: muted, channel: @channel)

    deliveries = record_deliveries do
      assert_difference -> { membership.reload.unread_count } => 1, -> { muted_membership.reload.unread_count } => 0 do
        reply("<div>both <span>@#{follower.name}</span> <span>@#{muted.name}</span></div>")
      end
    end
    assert_response :success
    types = ->(person) { deliveries.select { |id, _| id == person.id }.map { |_, payload| payload[:type] } }
    assert_equal %w[thread_reply thread_unread_counts unread_counts], types.(follower)
    assert_equal follower.unread_counts_payload, deliveries.find { |id, payload| id == follower.id && payload[:type] == "unread_counts" }.last
    assert_equal %w[thread_reply thread_unread_counts], types.(muted)
  end

  {
    "a thread reply" => -> { reply(mention(@people.first)) },
    "a reply also sent to the channel" => -> { reply("to all", also_in_channel: true) }
  }.each do |label, request|
    test "over the inline limit #{label} returns at once and a job tells everyone the same" do
      add_people(4)
      MessageNotificationService.inline_recipient_limit = 3

      deliveries = record_deliveries do
        assert_enqueued_with(job: MessageFanoutJob) { instance_exec(&request) }
      end
      assert_response :success
      assert_empty deliveries

      message = Message.find(response.parsed_body.dig("message", "id"))
      inline = record_deliveries { ThreadReplyService.broadcast(message: message, organization: @organization) }
      from_job = record_deliveries { perform_enqueued_jobs(only: MessageFanoutJob) }
      assert_equal inline, from_job
      assert_includes from_job.map { |_, payload| payload[:type] }, "own_thread_reply"
    end
  end

  test "over the inline limit an edit goes out from the job" do
    add_people(4)
    message = own_message
    MessageNotificationService.inline_recipient_limit = 3

    deliveries = record_deliveries do
      assert_enqueued_with(job: MessageFanoutJob) do
        patch "/api/v1/channels/#{@channel.id}/messages/#{message.id}", params: { message: { content: "Edited" } }, as: :json
      end
    end
    assert_response :success
    assert_empty deliveries

    from_job = record_deliveries { perform_enqueued_jobs(only: MessageFanoutJob) }
    assert_equal [ @user, *@people ].map(&:id).sort, from_job.map(&:first).sort
    assert_equal [ { type: "message_edit", message_id: message.id, channel_id: @channel.id } ], from_job.map(&:last).uniq
  end

  test "over the inline limit a deletion and the counts it takes off go out from the job, in the same order" do
    add_people(4)
    message = own_message
    members = @people.select { |person| @channel.channel_memberships.exists?(user: person) }
    MessageNotificationService.inline_recipient_limit = 3

    deliveries = record_deliveries do
      assert_enqueued_with(job: MessageFanoutJob) do
        delete "/api/v1/channels/#{@channel.id}/messages/#{message.id}", as: :json
      end
    end
    assert_response :success
    assert_empty deliveries

    from_job = record_deliveries { perform_enqueued_jobs(only: MessageFanoutJob) }
    assert_equal [ @user, *@people ].map(&:id).sort, from_job.select { |_, payload| payload[:type] == "message_delete" }.map(&:first).sort
    counts = from_job.select { |_, payload| payload[:type] == "unread_counts" }
    assert_equal members.map(&:id).sort, counts.map(&:first).sort
    counts.each { |user_id, payload| assert_equal User.find(user_id).unread_counts_payload, payload }
    members.each do |member|
      assert_equal %w[message_delete unread_counts], from_job.select { |id, _| id == member.id }.map { |_, payload| payload[:type] }
    end
  end

  test "a reply deleted before its fan-out job runs is not sent" do
    add_people(2)
    MessageNotificationService.inline_recipient_limit = 1
    reply("oops")
    assert_response :success
    Message.find(response.parsed_body.dig("message", "id")).update!(deleted_at: Time.current)

    assert_empty record_deliveries { perform_enqueued_jobs(only: MessageFanoutJob) }
  end

  test "archiving a channel sends each member with unread their own numbers" do
    add_people(4)
    Message.create!(user: @user, channel: @channel, content: "Unread for everyone")
    members = @people.select { |person| @channel.channel_memberships.exists?(user: person) }
    expected = members.to_h { |person| [ person.id, nil ] }

    deliveries = record_deliveries { @channel.update!(archived_at: Time.current) }
    expected.each_key { |id| expected[id] = User.find(id).unread_counts_payload }
    assert_equal expected, deliveries.select { |_, payload| payload[:type] == "unread_counts" }.to_h
  end
end
