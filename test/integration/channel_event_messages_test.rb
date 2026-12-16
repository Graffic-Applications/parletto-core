require "test_helper"
require "minitest/mock"

# The channel events Slack narrates (PCORE-531): leaving, renaming, the
# description and (un)archiving each post one system line in the channel,
# in the actor's name, on the join line's rules (JoinMessagesTest): no
# unread, mention, push or sidebar bump, never searched, nothing to act on,
# and none when the organization's join_messages_enabled is off.
class ChannelEventMessagesTest < ActionDispatch::IntegrationTest
  include ActiveJob::TestHelper

  EVENT_KINDS = [ Message::SYSTEM_LEAVE_KIND, Message::SYSTEM_RENAME_KIND, Message::SYSTEM_DESCRIPTION_KIND,
    Message::SYSTEM_ARCHIVE_KIND, Message::SYSTEM_UNARCHIVE_KIND, Message::SYSTEM_REMOVE_KIND,
    Message::SYSTEM_PIN_KIND ].freeze

  setup do
    @created_objects = []
    @user = create_user("event-ada@example.com", "Ada")
    @organization = create_organization("Event Org")
    @design = create_channel("design")
    ChannelMembership.create!(user: @user, channel: @design)
    @bo = create_user("event-bo@example.com", "Bo")
    OrganizationMembership.create!(user: @bo, organization: @organization, role: "member")
    @bo_membership = ChannelMembership.create!(user: @bo, channel: @design)
  end

  def event_lines(kind = nil)
    scope = @design.messages.where.not(kind: Message::MESSAGE_KIND)
    kind ? scope.where(kind: kind) : scope
  end

  # [user_id, payload] for every NotificationBroadcaster.deliver call in the block
  def record_deliveries
    deliveries = []
    recorder = ->(user:, payload:) { deliveries << [ user.id, payload ] }
    NotificationBroadcaster.stub(:deliver, recorder) { yield }
    deliveries
  end

  def sign_in(user)
    log_in_as user
    session[:current_organization_id] = @organization.id
  end

  def toggle_off
    @organization.update!(join_messages_enabled: false)
  end

  EVENT_KINDS.each do |kind|
    test "a #{kind} line counts as nothing and is left out of written messages and search" do
      @bo_membership.update!(last_read_at: 1.minute.ago, unread_count: 0)
      line = nil
      deliveries = record_deliveries do
        assert_no_enqueued_jobs(only: WebPushJob) do
          line = JoinMessages.post_line(user: @user, channel: @design, kind: kind, text: "Ada did @Bo a thing",
            archived: kind == Message::SYSTEM_ARCHIVE_KIND)
        end
      end

      assert line.persisted?
      assert line.system?
      assert_not_includes Message.written, line
      assert_empty Message.search("thing", user: @bo, organization: @organization)
      assert_equal 0, @bo_membership.reload.unread_count
      assert_nil @design.reload.last_message_at
      assert_equal 0, line.mentions.count
      bo_types = deliveries.select { |user_id, _| user_id == @bo.id }.map { |_, payload| payload[:type] }
      assert_equal [ "system_message" ], bo_types
      assert_equal kind, deliveries.first.last.dig(:message, :kind)
    end
  end

  test "leaving posts one line for the people still in it" do
    sign_in @bo

    deliveries = record_deliveries { delete "/api/v1/channels/#{@design.id}/leave", as: :json }

    assert_response :success
    line = event_lines(Message::SYSTEM_LEAVE_KIND).sole
    assert_equal "Bo left #design", line.plain_text
    assert_equal @bo, line.user
    assert_includes deliveries.map(&:first), @user.id
  end

  test "leaving with the toggle off posts nothing" do
    toggle_off
    sign_in @bo

    delete "/api/v1/channels/#{@design.id}/leave", as: :json

    assert_response :success
    assert_empty event_lines
  end

  test "a rename posts one line, and saving the same name posts none" do
    sign_in @user

    patch "/api/v1/channels/#{@design.id}", params: { channel: { name: "product" } }, as: :json
    assert_response :success
    patch "/api/v1/channels/#{@design.id}", params: { channel: { name: "product" } }, as: :json
    assert_response :success

    assert_equal [ "Ada renamed the channel from #design to #product" ], event_lines.pluck(:plain_text)
    assert_equal Message::SYSTEM_RENAME_KIND, event_lines.sole.kind
  end

  test "a rename with the toggle off posts nothing" do
    toggle_off
    sign_in @user

    patch "/api/v1/channels/#{@design.id}", params: { channel: { name: "product" } }, as: :json

    assert_response :success
    assert_equal "product", @design.reload.name
    assert_empty event_lines
  end

  test "setting the description posts it, as plain text cut at 200 characters, and clearing it says so" do
    sign_in @user
    long = "**Plans** <b>and</b> #{"x" * 220}"

    patch "/api/v1/channels/#{@design.id}", params: { channel: { description: "Ship it" } }, as: :json
    assert_response :success
    patch "/api/v1/channels/#{@design.id}", params: { channel: { description: "Ship it" } }, as: :json
    patch "/api/v1/channels/#{@design.id}", params: { channel: { description: long } }, as: :json
    assert_response :success
    patch "/api/v1/channels/#{@design.id}", params: { channel: { description: "" } }, as: :json
    assert_response :success

    texts = event_lines(Message::SYSTEM_DESCRIPTION_KIND).order(:id).pluck(:plain_text)
    assert_equal 3, texts.size
    assert_equal "Ada set the channel description: Ship it", texts[0]
    prefix = "Ada set the channel description: "
    assert texts[1].start_with?("#{prefix}**Plans** <b>and</b> xxx")
    assert texts[1].end_with?("…")
    assert_equal prefix.length + ChannelEventMessages::DESCRIPTION_LIMIT, texts[1].length
    assert_equal "Ada removed the channel description", texts[2]
    # The markup arrives escaped, as text
    assert_includes event_lines(Message::SYSTEM_DESCRIPTION_KIND).order(:id).second.content.to_s, "&lt;b&gt;"
  end

  test "renaming and describing at once posts a line for each" do
    sign_in @user

    patch "/api/v1/channels/#{@design.id}", params: { channel: { name: "product", description: "Roadmap" } }, as: :json

    assert_response :success
    assert_equal [ Message::SYSTEM_RENAME_KIND, Message::SYSTEM_DESCRIPTION_KIND ], event_lines.order(:id).pluck(:kind)
  end

  test "a description with the toggle off posts nothing" do
    toggle_off
    sign_in @user

    patch "/api/v1/channels/#{@design.id}", params: { channel: { description: "Ship it" } }, as: :json

    assert_response :success
    assert_equal "Ship it", @design.reload.description
    assert_empty event_lines
  end

  test "a bot setting the description posts no line" do
    bot_user = User.create!(name: "Helper", email: "event-bot@example.com", password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42", bot: true)
    @design.update!(description: "Ship it")

    assert_empty ChannelEventMessages.updated(user: bot_user, channel: @design)
    assert_empty event_lines
  end

  test "archiving posts its line in the archived channel, which still refuses a normal post" do
    sign_in @user

    patch "/api/v1/channels/#{@design.id}/archive", as: :json

    assert_response :success
    assert @design.reload.archived?
    line = event_lines.sole
    assert_equal [ Message::SYSTEM_ARCHIVE_KIND, "Ada archived this channel" ], [ line.kind, line.plain_text ]

    post "/api/v1/channels/#{@design.id}/messages", params: { message: { content: "still here?" } }, as: :json
    assert_response :forbidden
    assert_equal 1, @design.messages.count
    # Nor does any other event line get in while it is archived
    assert_nil ChannelEventMessages.left(user: @bo, channel: @design)

    patch "/api/v1/channels/#{@design.id}/unarchive", as: :json

    assert_response :success
    assert_equal "Ada unarchived this channel", event_lines(Message::SYSTEM_UNARCHIVE_KIND).sole.plain_text
  end

  test "archiving and unarchiving with the toggle off post nothing" do
    toggle_off
    sign_in @user

    patch "/api/v1/channels/#{@design.id}/archive", as: :json
    assert_response :success
    patch "/api/v1/channels/#{@design.id}/unarchive", as: :json
    assert_response :success

    assert_empty event_lines
  end

  test "removing someone from the organization posts nothing in their channels" do
    sign_in @user

    delete "/api/v1/organizations/#{@organization.id}/members/#{@bo.id}", as: :json

    assert_response :success
    assert_empty event_lines
  end

  test "an event line takes no edit, reaction, reply, pin or save" do
    line = ChannelEventMessages.unarchived(user: @bo, channel: @design)
    sign_in @bo
    base = "/api/v1/channels/#{@design.id}/messages/#{line.id}"

    patch base, params: { message: { content: "edited" } }, as: :json
    assert_response :unprocessable_entity
    post "#{base}/reactions", params: { emoji: "👍" }, as: :json
    assert_response :unprocessable_entity
    post "#{base}/replies", params: { message: { content: "reply" } }, as: :json
    assert_response :unprocessable_entity
    post "/api/v1/channels/#{@design.id}/pins", params: { message_id: line.id }, as: :json
    assert_response :not_found
    post "/api/v1/messages/#{line.id}/save", as: :json
    assert_response :not_found

    assert_equal "Bo unarchived this channel", line.reload.plain_text
  end

  test "no line in a DM" do
    dm = Channel.find_or_create_dm([ @user.id, @bo.id ], @organization)

    assert_nil ChannelEventMessages.left(user: @bo, channel: dm)
    assert_nil ChannelEventMessages.archived(user: @bo, channel: dm)
  end

  test "the pin line goes in a DM too, but never in a bot's name" do
    dm = Channel.find_or_create_dm([ @user.id, @bo.id ], @organization)
    bot_user = User.create!(name: "Helper", email: "event-pin-bot@example.com", password: "parletto-demo-42",
      password_confirmation: "parletto-demo-42", bot: true)

    assert_equal "Bo pinned a message to this conversation", ChannelEventMessages.pinned(user: @bo, channel: dm).plain_text
    assert_nil ChannelEventMessages.pinned(user: bot_user, channel: @design)
  end
end
