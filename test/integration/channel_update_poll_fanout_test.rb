require "test_helper"
require "minitest/mock"

# A rename, a topic or posting change and a poll vote tell everyone who sees
# the channel (for a vote, its members). Beyond
# MessageNotificationService.inline_recipient_limit the telling runs in
# ChannelFanoutJob or PollFanoutJob, which send what the request would have
# (PCORE-501).
class ChannelUpdatePollFanoutTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("cupf-me@example.com", "CUPF Owner")
    @organization = create_organization("CUPF Org")
    # Only channel_updated here: the rename and description lines are
    # ChannelEventMessagesTest's (PCORE-531)
    @organization.update!(join_messages_enabled: false)
    @channel = create_channel("cupf")
    ChannelMembership.create!(user: @user, channel: @channel)
    4.times { |index| add_person(index, in_channel: index.even?) }
    message = Message.new(user: @user, channel: @channel, content: "<div>📊 Poll: Lunch?</div>")
    message.poll = Poll.build_from(question: "Lunch?", option_texts: %w[Pizza Sushi])
    message.save!
    @poll = message.poll
    log_in_as @user
  end

  teardown do
    MessageNotificationService.inline_recipient_limit = 100
  end

  # Half of them only see it as a public channel
  def add_person(index, in_channel:)
    person = create_user("cupf-#{index}@example.com", "CUPF Person #{index}")
    OrganizationMembership.create!(user: person, organization: @organization, role: "member")
    ChannelMembership.create!(user: person, channel: @channel) if in_channel
    person
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def update_channel(attributes)
    patch "/api/v1/channels/#{@channel.id}", params: { channel: attributes }, as: :json
  end

  def vote(option)
    post "/api/v1/channels/#{@channel.id}/polls/#{@poll.id}/vote", params: { option_id: option.id }, as: :json
  end

  # The request's broadcasts in the channel as it is, then the next request's
  # beyond the limit: none in the request, then +job+'s
  def inline_and_from_job(job, recipients, first, second)
    inline = record_deliveries { first.() }
    assert_response :success

    MessageNotificationService.inline_recipient_limit = recipients - 1
    in_request = record_deliveries do
      assert_enqueued_with(job: job) { second.() }
    end
    assert_response :success
    assert_empty in_request

    [ inline, record_deliveries { perform_enqueued_jobs(only: job) } ]
  end

  {
    "a rename" => [ { name: "cupf-one" }, { name: "cupf-two" } ],
    "a topic change" => [ { description: "One" }, { description: "Two" } ],
    "a posting change" => [ { only_owners_can_post: true }, { only_owners_can_post: false } ]
  }.each do |label, (first, second)|
    test "#{label} goes to everyone who can see the channel, and over the inline limit the job sends the same" do
      recipient_ids = @channel.broadcast_recipients.pluck(:id).sort
      inline, from_job = inline_and_from_job(ChannelFanoutJob, recipient_ids.size,
        -> { update_channel(first) }, -> { update_channel(second) })

      assert_equal recipient_ids, inline.map(&:first).sort
      assert_equal [ "channel_updated" ], inline.map { |_, payload| payload[:type] }.uniq
      # Only the second change differs
      changed = second.transform_keys { |key| key == :only_owners_can_post ? key : :"channel_#{key}" }
      assert_equal inline.map { |user_id, payload| [ user_id, payload.merge(changed) ] }, from_job
    end
  end

  test "a vote goes to the channel's members, each with their own choice, and over the inline limit the job sends the same" do
    member_ids = PollBroadcastService.recipients(@poll).pluck(:id).sort
    pizza, sushi = @poll.options.to_a
    other = User.find(member_ids.find { |id| id != @user.id })
    @poll.vote!(user: other, option: sushi)

    inline = record_deliveries { vote(pizza) }
    assert_response :success
    assert_equal member_ids, inline.map(&:first).sort
    # The same as Poll#as_json_for gives each of them
    poll = @poll.reload
    inline.each { |user_id, payload| assert_equal poll.as_json_for(User.find(user_id)), payload[:poll] }
    assert_equal pizza.id, inline.to_h[@user.id][:poll][:my_option_id]
    assert_equal sushi.id, inline.to_h[other.id][:poll][:my_option_id]

    PollVote.where(user: @user).delete_all
    _, from_job = inline_and_from_job(PollFanoutJob, member_ids.size, -> { }, -> { vote(pizza) })
    assert_equal inline, from_job
  end

  test "closing a poll sends the final counts from its own job, even over the limit" do
    MessageNotificationService.inline_recipient_limit = 1
    @poll.update_columns(closes_at: 1.minute.ago)

    deliveries = record_deliveries { ClosePollsJob.perform_now }
    assert_equal PollBroadcastService.recipients(@poll).pluck(:id).sort,
      deliveries.select { |_, payload| payload[:type] == "poll_update" }.map(&:first).sort
    assert_no_enqueued_jobs only: PollFanoutJob
  end

  # Solid Queue runs one job per key at a time, so a vote waits for the
  # fan-out of the poll's message
  test "the poll job takes turns with the channel's message fan-outs" do
    assert_equal MessageFanoutJob.new(@poll.message, @organization).concurrency_key, PollFanoutJob.new(@poll).concurrency_key
  end

  # Over the limit, a request loads no one but the person who made it,
  # however many people there are
  test "over the limit a rename or a vote loads the same records with 5 more people" do
    MessageNotificationService.inline_recipient_limit = 1
    pizza, sushi = @poll.options.to_a
    names = %w[cupf-a cupf-b].cycle
    requests = { "rename" => -> { update_channel(name: names.next) }, "vote" => -> { vote([ pizza, sushi ].rotate!.first) } }
    # Warm up, so both counts below come from the same code paths
    requests.each_value(&:call)

    loaded = -> {
      requests.transform_values do |request|
        counts = Hash.new(0)
        callback = ->(*, payload) { counts[payload[:class_name]] += payload[:record_count] }
        ActiveSupport::Notifications.subscribed(callback, "instantiation.active_record") { request.() }
        assert_response :success
        counts
      end
    }
    before = loaded.()
    5.times { |index| add_person(10 + index, in_channel: true) }
    after = loaded.()

    assert_equal before, after
    assert_operator before.dig("rename", "User").to_i, :<=, 1
    assert_operator before.dig("vote", "User").to_i, :<=, 1
  end
end
