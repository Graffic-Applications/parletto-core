require "test_helper"
require "minitest/mock"

# Sending in a public channel tells the whole organization (PCORE-472). The
# fan-out takes a fixed number of queries however many people there are
# (beyond MessageNotificationService.inline_recipient_limit it runs in a job),
# and only the channel's members get unread_counts: the message changes no
# one else's badges.
class PublicChannelSendTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  def setup
    @created_objects = []
    @user = create_user("public-send-me@example.com", "Public Sender")
    @organization = create_organization("Public Send Org")
    @channel = create_channel("public-send")
    @elsewhere = create_channel("public-send-elsewhere")
    ChannelMembership.create!(user: @user, channel: @channel)
    ChannelMembership.create!(user: @user, channel: @elsewhere)
    @people = []
    log_in_as @user
  end

  # +count+ more people: every other one joins the channel, and each has an
  # unread mention in another channel and a thread-only reply mentioning them,
  # so every query the unread payloads can run does run
  def add_people(count)
    root = Message.create!(user: @user, channel: @elsewhere, content: "Thread for people")
    count.times do
      index = @people.size
      person = create_user("public-send-#{index}@example.com", "Person #{index}")
      OrganizationMembership.create!(user: person, organization: @organization, role: "member")
      ChannelMembership.create!(user: person, channel: @channel, last_read_at: 1.hour.ago) if index.even?
      ChannelMembership.create!(user: person, channel: @elsewhere, last_read_at: 1.hour.ago)
      ThreadParticipation.create!(user: person, root_message: root, last_read_at: 1.hour.ago)
      @people << person
    end
    @people.last(count).each do |person|
      MessageCreationService.create(params: { content: "<div>hey <span>@#{person.name}</span></div>" },
        user: @user, channel: @elsewhere, organization: @organization)
      ThreadReplyService.create(message: Message.new(content: "<div>reply <span>@#{person.name}</span></div>"),
        user: @user, channel: @elsewhere, root_message: root, organization: @organization)
    end
  end

  def queries_to_send(text)
    queries = []
    counter = ->(*, payload) { queries << payload[:sql] unless payload[:name].in?([ "SCHEMA", "TRANSACTION" ]) }
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") do
      post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: text } }, as: :json
    end
    assert_response :success
    queries
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  test "the number of queries to send does not grow with the organization" do
    add_people(2)
    queries_to_send("Warm-up")
    few = queries_to_send("With a few people").size

    add_people(10)
    many = queries_to_send("With many more people")

    assert_equal few, many.size, many.join("\n")
  end

  test "everyone gets the message, only the channel's members get unread counts" do
    add_people(4)
    members, previewers = @people.partition { |person| @channel.channel_memberships.exists?(user: person) }

    deliveries = record_deliveries do
      post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "hi all" } }, as: :json
    end
    assert_response :success

    by_type = deliveries.group_by { |_, payload| payload[:type] }
    assert_equal @people.map(&:id).sort, by_type["new_message"].map(&:first).sort
    assert_equal members.map(&:id).sort, by_type["unread_counts"].map(&:first).sort
    assert_empty previewers.map(&:id) & by_type["unread_counts"].map(&:first)
    by_type["unread_counts"].each do |user_id, payload|
      assert_equal User.find(user_id).unread_counts_payload, payload
    end
    # Each member gets the message before their new counts
    members.each do |member|
      assert_equal %w[new_message unread_counts], deliveries.select { |id, _| id == member.id }.map { |_, payload| payload[:type] }
    end
  end

  test "over the inline limit the send returns at once and a job tells everyone the same" do
    add_people(4)
    MessageNotificationService.inline_recipient_limit = 3

    deliveries = record_deliveries do
      assert_enqueued_with(job: MessageFanoutJob) do
        post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "hi all" } }, as: :json
      end
    end
    assert_response :success
    assert response.parsed_body.dig("message", "id")
    assert_empty deliveries

    message = Message.find(response.parsed_body.dig("message", "id"))
    inline = record_deliveries { MessageNotificationService.new(message: message, organization: @organization).broadcast }
    from_job = record_deliveries { perform_enqueued_jobs(only: MessageFanoutJob) }
    assert_equal inline, from_job
    assert_equal [ @user.id, *@people.map(&:id) ].sort, from_job.map(&:first).uniq.sort
  ensure
    MessageNotificationService.inline_recipient_limit = 100
  end

  test "a message deleted before its fan-out job runs is not sent as new" do
    add_people(2)
    MessageNotificationService.inline_recipient_limit = 1
    post "/api/v1/channels/#{@channel.id}/messages", params: { message: { content: "oops" } }, as: :json
    assert_response :success
    Message.find(response.parsed_body.dig("message", "id")).update!(deleted_at: Time.current)

    deliveries = record_deliveries { perform_enqueued_jobs(only: MessageFanoutJob) }
    assert_empty deliveries
  ensure
    MessageNotificationService.inline_recipient_limit = 100
  end

  test "each person's numbers in a batch are their own, as if worked out alone" do
    add_people(4)
    # Different read points in the same channels, so a mention or a read
    # point of one person would show in another's numbers if they mixed
    @people.each_with_index do |person, index|
      person.channel_memberships.update_all(last_read_at: (index * 10).minutes.ago - 1.minute)
    end
    MessageCreationService.create(params: { content: "<div>hey <span>@#{@people.first.name}</span></div>" },
      user: @user, channel: @channel, organization: @organization)
    @people.second.channel_memberships.find_by!(channel: @elsewhere).update!(notification_level: "muted")

    together = User.unread_counts_payloads(@people)
    @people.each do |person|
      assert_equal User.unread_counts_payloads([ person ]).fetch(person.id), together.fetch(person.id), person.name
    end
    assert_nil together.fetch(@people.second.id)[:counts][@elsewhere.id]
    assert_equal 1, together.fetch(@people.first.id)[:mention_counts][@channel.id]
  end
end
