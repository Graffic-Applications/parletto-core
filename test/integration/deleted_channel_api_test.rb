require "test_helper"

# PCORE-107: a deleted channel is gone, even for its members. Every messages
# and polls endpoint nested under it answers 404, as GET /api/v1/channels/:id
# does since PCORE-105, and nothing is changed or broadcast.
class DeletedChannelApiTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("deleted-channel-author@example.com", "Deleted Channel Author")
    @organization = create_organization("Deleted Channel Org")
    @channel = create_channel("deleted-channel")
    ChannelMembership.create!(user: @user, channel: @channel)

    @message = @channel.messages.create!(user: @user, content: "<div>hello</div>")
    @reply = @channel.messages.create!(user: @user, content: "<div>a reply</div>", thread_root: @message)
    @message.reactions.create!(user: @user, emoji: "👍")

    poll_message = Message.new(user: @user, channel: @channel, content: "<div>📊 Poll: Lunch?</div>")
    poll_message.poll = Poll.build_from(question: "Lunch?", option_texts: %w[Pizza Sushi])
    poll_message.save!
    @poll = poll_message.poll

    log_in_as @user
  end

  def requests
    base = "/api/v1/channels/#{@channel.id}"
    msg = "#{base}/messages/#{@message.id}"
    {
      "list messages" => [ :get, "#{base}/messages" ],
      "post a message" => [ :post, "#{base}/messages", { message: { content: "<div>new</div>" } } ],
      "show a message" => [ :get, msg ],
      "edit a message" => [ :patch, msg, { message: { content: "<div>edited</div>" } } ],
      "read a thread" => [ :get, "#{msg}/thread" ],
      "reply in a thread" => [ :post, "#{msg}/replies", { message: { content: "<div>reply</div>" } } ],
      "mark a thread read" => [ :post, "#{msg}/mark_read" ],
      "mark unread from a message" => [ :post, "#{msg}/mark_unread" ],
      "mute a thread" => [ :patch, "#{msg}/thread/mute" ],
      "react to a message" => [ :post, "#{msg}/reactions", { emoji: "🎉" } ],
      "remove a reaction" => [ :delete, "#{msg}/reactions/#{ERB::Util.url_encode("👍")}" ],
      "read edit history" => [ :get, "#{msg}/edit_history" ],
      "create a poll" => [ :post, "#{base}/polls", { poll: { question: "Tea?", options: %w[Yes No] } } ],
      "vote in a poll" => [ :post, "#{base}/polls/#{@poll.id}/vote", { option_id: @poll.options.first.id } ],
      # Last, so the live-channel test can still use the message before it
      "delete a message" => [ :delete, msg ]
    }
  end

  # Row counts and latest update of everything these endpoints can touch
  def snapshot
    [ Message, MessageEdit, Reaction, Poll, PollOption, PollVote, ThreadParticipation, ChannelMembership ].map do |model|
      [ model.name, model.count, model.maximum(:updated_at) ]
    end
  end

  test "every messages and polls endpoint 404s for a member of a deleted channel and changes nothing" do
    @channel.update_columns(deleted_at: Time.current)

    requests.each do |name, (verb, path, params)|
      broadcasts = []
      before = snapshot

      NotificationBroadcaster.stub(:deliver, ->(**args) { broadcasts << args }) do
        assert_no_enqueued_jobs do
          send(verb, path, params: params, as: :json)
        end
      end

      assert_response :not_found, "#{name} should be 404"
      assert_equal before, snapshot, "#{name} changed data"
      assert_empty broadcasts, "#{name} broadcast"
    end
  end

  test "the same endpoints still work on a live channel" do
    requests.each do |name, (verb, path, params)|
      send(verb, path, params: params, as: :json)
      assert_response :success, "#{name} should succeed on a live channel"
    end
  end
end
