require "test_helper"

# GET /api/v1/channels/:id gates the header and the read marker; the web
# client reads history from GET .../messages, so the channel request builds
# the latest page only when asked for with ?include=messages (PCORE-738).
class ChannelShowMessagesOptInTest < ActionDispatch::IntegrationTest
  def setup
    @created_objects = []
    @user = create_user("show-opt-in-me@example.com", "Opt In Me")
    @organization = create_organization("Show Opt In Org")
    @channel = create_channel("show-opt-in-room")
    ChannelMembership.create!(user: @user, channel: @channel)
    @messages = 3.times.map { |i| Message.create!(user: @user, channel: @channel, content: "<div>Line #{i}</div>") }
    log_in_as @user
  end

  # The SQL of each query that reads messages or their rich text
  def message_queries
    queries = []
    counter = lambda do |*, payload|
      queries << payload[:sql] if payload[:sql].match?(/\ASELECT "(messages|action_text_rich_texts)"\.\*/)
    end
    ActiveSupport::Notifications.subscribed(counter, "sql.active_record") { yield }
    queries
  end

  test "opening a channel sends the channel and read marker without loading messages" do
    queries = message_queries { get "/api/v1/channels/#{@channel.id}", as: :json }

    assert_response :success
    assert_equal %w[channel last_read_at], response.parsed_body.keys.sort
    assert_equal @channel.id, response.parsed_body.dig("channel", "id")
    assert_empty queries
  end

  test "?include=messages adds the latest page, oldest first" do
    queries = message_queries { get "/api/v1/channels/#{@channel.id}", params: { include: "messages" }, as: :json }

    assert_response :success
    assert_equal @messages.map(&:id), response.parsed_body["messages"].map { |m| m["id"] }
    assert_not_empty queries
  end
end
